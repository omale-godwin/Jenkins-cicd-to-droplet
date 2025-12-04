import { BadRequestException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientProxy } from '@nestjs/microservices';
import { Model, Types } from 'mongoose';
import { firstValueFrom, retry } from 'rxjs';
import { Group, GroupDocument } from '../db/schemas/Group.schema';
import { Workspace, WorkspaceDocument } from '../db/schemas/Workspace.schema';
import { Product, ProductDocument } from '../db/schemas/Product.schema';
import { GroupProduct, GroupProductDocument } from '../db/schemas/GroupProduct.schema';

@Injectable()
export class GroupProductsService {
  constructor(
    @InjectModel(Group.name) private readonly groupModel: Model<GroupDocument>,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(GroupProduct.name) private readonly groupProductModel: Model<GroupProductDocument>,
    @Inject('AUTH_RABBITMQ_SERVICE') private readonly authClient: ClientProxy,
  ) {}

  async assignProductToGroup(params: { groupId: string; productId: string; assignedBy: string }): Promise<{ assigned: boolean }>{
    const { groupId, productId, assignedBy } = params;
    if (!Types.ObjectId.isValid(groupId)) throw new BadRequestException('invalid groupId');
    if (!Types.ObjectId.isValid(productId)) throw new BadRequestException('invalid productId');
    if (!Types.ObjectId.isValid(assignedBy)) throw new BadRequestException('invalid assignedBy');

    const group = await this.groupModel.findById(groupId).lean();
    if (!group) throw new NotFoundException('Group not found');
    const product = await this.productModel.findById(productId).lean();
    if (!product) throw new NotFoundException('Product not found');

    // Ensure workspace alignment
    const workspaceId = group.workspaceId;
    if (!workspaceId) throw new BadRequestException('Group has no workspaceId');

    try {
      await this.groupProductModel.updateOne(
        { groupId: new Types.ObjectId(groupId), productId: new Types.ObjectId(productId) },
        {
          $setOnInsert: {
            workspaceId: new Types.ObjectId(workspaceId),
            assignedBy: new Types.ObjectId(assignedBy),
            status: 'ACTIVE',
          },
        },
        { upsert: true }
      );
    } catch (e: any) {
      if (e?.code === 11000) {
        // already exists
        return { assigned: true };
      }
      throw e;
    }

    return { assigned: true };
  }

  async assignProductsToGroup(params: { groupId: string; productIds: string[]; assignedBy: string }): Promise<{ successCount: number; failureCount: number; results: Array<{ productId: string; status: 'assigned' | 'exists' | 'invalid' | 'not_found' }> }>{
    const { groupId, productIds, assignedBy } = params;
    if (!Types.ObjectId.isValid(groupId)) throw new BadRequestException('invalid groupId');
    if (!Types.ObjectId.isValid(assignedBy)) throw new BadRequestException('invalid assignedBy');
    if (!Array.isArray(productIds) || productIds.length === 0) throw new BadRequestException('productIds must be a non-empty array');

    const uniqueIds = Array.from(new Set(productIds.map(String)));
    const invalidIds = uniqueIds.filter(id => !Types.ObjectId.isValid(id));
    const candidateIds = uniqueIds.filter(id => Types.ObjectId.isValid(id));

    const group = await this.groupModel.findById(groupId).lean();
    if (!group) throw new NotFoundException('Group not found');
    const workspaceId = group.workspaceId;
    if (!workspaceId) throw new BadRequestException('Group has no workspaceId');

    // Validate products existence
    const productObjectIds = candidateIds.map(id => new Types.ObjectId(id));
    const products = await this.productModel.find({ _id: { $in: productObjectIds } }).select({ _id: 1 }).lean();
    const foundSet = new Set(products.map(p => p._id.toString()));
    const notFound = candidateIds.filter(id => !foundSet.has(id));

    // Existing mappings to skip
    const existingMappings = await this.groupProductModel
      .find({ groupId: new Types.ObjectId(groupId), productId: { $in: productObjectIds } })
      .select({ productId: 1 })
      .lean();
    const existingSet = new Set(existingMappings.map(m => m.productId.toString()));

    const toInsertIds = candidateIds.filter(id => foundSet.has(id) && !existingSet.has(id));
    const docs = toInsertIds.map(id => ({
      groupId: new Types.ObjectId(groupId),
      workspaceId: new Types.ObjectId(workspaceId),
      productId: new Types.ObjectId(id),
      assignedBy: new Types.ObjectId(assignedBy),
      status: 'ACTIVE',
    }));

    let insertedCount = 0;
    try {
      if (docs.length > 0) {
        const inserted = await this.groupProductModel.insertMany(docs, { ordered: false });
        insertedCount = inserted.length;
      }
    } catch (err: any) {
      // On rare race duplicates, count what did insert
      if (Array.isArray(err?.insertedDocs)) insertedCount = err.insertedDocs.length;
    }

    const successCount = insertedCount;
    const existsCount = existingSet.size;
    const notFoundCount = notFound.length;
    const invalidCount = invalidIds.length;
    const failureCount = existsCount + notFoundCount + invalidCount;

    const results: Array<{ productId: string; status: 'assigned' | 'exists' | 'invalid' | 'not_found' }> = uniqueIds.map(id => {
      if (!Types.ObjectId.isValid(id)) return { productId: id, status: 'invalid' };
      if (!foundSet.has(id)) return { productId: id, status: 'not_found' };
      if (existingSet.has(id)) return { productId: id, status: 'exists' };
      // If in candidate and not found in existing, we attempted to insert
      return { productId: id, status: toInsertIds.includes(id) ? 'assigned' : 'exists' };
    });

    return { successCount, failureCount, results };
  }

  async removeProductFromGroup(params: { groupId: string; productId: string }): Promise<{ removed: boolean }>{
    const { groupId, productId } = params;
    if (!Types.ObjectId.isValid(groupId)) throw new BadRequestException('invalid groupId');
    if (!Types.ObjectId.isValid(productId)) throw new BadRequestException('invalid productId');

    const res = await this.groupProductModel.findOneAndDelete({
      groupId: new Types.ObjectId(groupId),
      productId: new Types.ObjectId(productId),
    });
    if (!res) throw new NotFoundException('Mapping not found');
    return { removed: true };
  }

  async listGroupProducts(params: { groupId: string; search?: string; first?: number; after?: string; page?: number; pageSize?: number }): Promise<{
    nodes: Array<{ id: string; name: string; description?: string; addedBy: string; addedByUser?: { id: string; firstName?: string; lastName?: string; email?: string; image?: string }, cursor: string }>; 
    totalCount: number; 
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    meta?: { currentPage: number; pageSize: number; totalItems: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
  }>{
    const { groupId } = params;
    if (!Types.ObjectId.isValid(groupId)) throw new BadRequestException('invalid groupId');

    const gpFilter: any = { groupId: new Types.ObjectId(groupId) };

    const pageSize = Math.min(Math.max((params.pageSize ?? params.first ?? 20), 1), 100);
    const totalCount = await this.groupProductModel.countDocuments(gpFilter);
    let skip = 0;
    if (params.page && params.page > 0) {
      skip = (params.page - 1) * pageSize;
    } else if (params.after && Types.ObjectId.isValid(params.after)) {
      skip = await this.groupProductModel.countDocuments({ ...gpFilter, _id: { $gt: new Types.ObjectId(params.after) } });
    }
    const currentPage = Math.floor(skip / pageSize) + 1;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const hasNextPage = currentPage < totalPages;
    const hasPrevPage = currentPage > 1;

    const gpItems = await this.groupProductModel
      .find(gpFilter)
      .sort({ _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean();

    const endCursor = gpItems.length ? gpItems[gpItems.length - 1]._id.toString() : null;

    const productIds = gpItems.map(r => r.productId);
    const prodFilter: any = { _id: { $in: productIds } };
    if (params.search) {
      prodFilter.name = { $regex: params.search, $options: 'i' };
    }
    const products = await this.productModel.find(prodFilter).lean();

    const nodes = products.map((p: any) => ({
      id: p._id.toString(),
      name: p.name,
      description: p.description,
      addedBy: p.addedBy?.toString?.() || '',
    }));

    const userIds = Array.from(new Set(nodes.map(n => n.addedBy).filter(Boolean)));
    const users = await this.getUsersByIds(userIds);
    const nodesWithProfiles = nodes.map(n => {
      const u = users.find(x => x.id === n.addedBy);
      return {
        ...n,
        addedByUser: u ? {
          id: u.id,
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          image: u.image || u.imageUrl || u.avatarUrl || null,
        } : undefined,
      };
    });

    const cursorByProductId = new Map(gpItems.map(r => [r.productId?.toString?.(), r._id.toString()]));
    const nodesWithCursor = nodesWithProfiles.map(n => ({ ...n, cursor: cursorByProductId.get(n.id) || '' }));

    return {
      nodes: nodesWithCursor,
      totalCount,
      pageInfo: { hasNextPage, endCursor },
      meta: {
        currentPage,
        pageSize,
        totalItems: totalCount,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
    };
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
