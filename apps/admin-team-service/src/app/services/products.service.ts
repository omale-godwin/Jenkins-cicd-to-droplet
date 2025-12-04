import { BadRequestException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product, ProductDocument } from '../db/schemas/Product.schema';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, retry } from 'rxjs';

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @Inject('AUTH_RABBITMQ_SERVICE') private readonly authClient: ClientProxy,
  ) {}

  async createProduct(params: { name: string; description?: string; addedBy: string }): Promise<{ id: string }> {
    const name = (params.name || '').trim();
    if (!name) throw new BadRequestException('name is required');
    const addedBy = params.addedBy;
    if (!Types.ObjectId.isValid(addedBy)) throw new BadRequestException('invalid addedBy');

    try {
      const doc = await this.productModel.create({
        name,
        description: params.description,
        addedBy: new Types.ObjectId(addedBy),
      });
      return { id: doc._id.toString() };
    } catch (e: any) {
      if (e?.code === 11000) {
        throw new BadRequestException('Product name already exists');
      }
      throw e;
    }
  }

  async deleteProduct(params: { productId: string }): Promise<{ deleted: boolean }> {
    const { productId } = params;
    if (!Types.ObjectId.isValid(productId)) throw new BadRequestException('invalid productId');
    const res = await this.productModel.findByIdAndDelete(new Types.ObjectId(productId));
    if (!res) throw new NotFoundException('Product not found');
    return { deleted: true };
  }

  async listProducts(params: { search?: string; first?: number; after?: string }): Promise<{
    nodes: Array<{ id: string; name: string; description?: string; addedBy: string; addedByUser?: { id: string; firstName?: string; lastName?: string; email?: string; image?: string }; createdAt: Date; updatedAt: Date }>;
    totalCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  }> {
    const filter: any = {};
    if (params.search) {
      filter.name = { $regex: params.search, $options: 'i' };
    }

    const pageSize = Math.min(Math.max(params.first ?? 20, 1), 100);
    const cursorFilter = { ...filter };
    if (params.after && Types.ObjectId.isValid(params.after)) {
      cursorFilter._id = { $lt: new Types.ObjectId(params.after) };
    }

    const rows = await this.productModel
      .find(cursorFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(pageSize + 1)
      .lean();

    const hasNextPage = rows.length > pageSize;
    const items = hasNextPage ? rows.slice(0, pageSize) : rows;
    const endCursor = items.length ? items[items.length - 1]._id.toString() : null;
    const totalCount = await this.productModel.countDocuments(filter);

    const nodes = items.map((p: any) => ({
      id: p._id.toString(),
      name: p.name,
      description: p.description,
      addedBy: p.addedBy?.toString?.() || '',
      createdAt: p.createdAt as Date,
      updatedAt: p.updatedAt as Date,
    }));

    const userIds = Array.from(new Set(nodes.map(n => n.addedBy).filter(Boolean)));
    const users = await this.getUsersByIds(userIds);

    const nodesWithProfiles = nodes.map(n => {
      const u = users.find(x => x.id === n.addedBy);
      const profile = u
        ? {
            id: u.id,
            firstName: u.firstName,
            lastName: u.lastName,
            email: u.email,
            image: u.image || u.imageUrl || u.avatarUrl || null,
          }
        : undefined;
      return {
        ...n,
        // Keep only this populated key
        addedByUser: profile,
      };
    });

    return { nodes: nodesWithProfiles, totalCount, pageInfo: { hasNextPage, endCursor } };
  }

  private async getUsersByIds(userIds: string[]): Promise<any[]> {
    const uniqueUserIds = [...new Set(userIds)].filter(Boolean);
    if (uniqueUserIds.length === 0) return [];
    const userPromises = uniqueUserIds.map(id =>
      firstValueFrom(this.authClient.send('auth.getUserById', { userId: id }).pipe(retry({ count: 3, delay: 200 })))
        .then(res => (res && res.success && res.user) ? res.user : null)
        .catch(() => null)
    );
    const results = await Promise.all(userPromises);
    return results.filter(Boolean);
  }
}
