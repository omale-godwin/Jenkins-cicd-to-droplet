import { Controller, Logger } from '@nestjs/common';
import { MessagePattern, EventPattern, Payload, Ctx } from '@nestjs/microservices';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { OrganizationUnit, OrganizationUnitDocument } from '../db/schemas/organization-unit.schema';
import { MemberUnitRole, MemberUnitRoleDocument } from '../db/schemas/member-unit-role.schema';
import { RmqContext } from '@nestjs/microservices';

@Controller()
export class RabbitController {
  private readonly logger = new Logger(RabbitController.name);

 
  @MessagePattern('hello_message')
  async handleHelloMessage(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      this.logger.log(`📨 [RabbitController] Received hello message: ${JSON.stringify(data)}`);
      
      // Return a response
      const result = {
        status: 'success',
        receivedMessage: data.content,
        processedAt: new Date().toISOString(),
        response: `Hello back! I received: "${data.content}"`
      };
      channel.ack(originalMsg);
      return result;
    } catch (error) {
      console.error('Error in handleHelloMessage:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }

  @EventPattern('hello_event')
  async handleHelloEvent(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      this.logger.log(`🎯 [RabbitController] Received hello event: ${JSON.stringify(data)}`);
      // No return for events
      channel.ack(originalMsg);
    } catch (error) {
      console.error('Error in handleHelloEvent:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
    }
  }

  // Add a health check pattern
  @MessagePattern('health_check')
  async healthCheck(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = {
        status: 'ok',
        service: 'rabbitmq_handler',
        timestamp: new Date().toISOString()
      };
      channel.ack(originalMsg);
      return result;
    } catch (error) {
      console.error('Error in healthCheck:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }

  constructor(
    @InjectModel(OrganizationUnit.name) private organizationUnitModel: Model<OrganizationUnitDocument>,
    @InjectModel(MemberUnitRole.name) private memberUnitRoleModel: Model<MemberUnitRoleDocument>,
  ) {}

  @MessagePattern('org.getOrganizationUnit')
  async getOrganizationUnit(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const unitId = data?.unitId;
      if (!unitId || !Types.ObjectId.isValid(unitId)) {
        const result = { success: false, error: 'Invalid unitId' };
        channel.ack(originalMsg);
        return result;
      }
      const unit = await this.organizationUnitModel.findById(unitId).lean();
      if (!unit) {
        const result = { success: false, error: 'Organization unit not found' };
        channel.ack(originalMsg);
        return result;
      }
      const result = { success: true, unit };
      channel.ack(originalMsg);
      return result;
    } catch (error) {
      console.error('Error in getOrganizationUnit:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }

  @MessagePattern('org.listOrganizationUnits')
  async listOrganizationUnits(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const filter: any = {};
      if (data?.status) filter.status = data.status; else filter.status = 'ACTIVE';
      const units = await this.organizationUnitModel.find(filter).lean();
      const result = { success: true, units };
      channel.ack(originalMsg);
      return result;
    } catch (error) {
      console.error('Error in listOrganizationUnits:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }

  @MessagePattern('org.listHeads')
  async listHeads(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const status = data?.status || 'ACTIVE';
      const first = Math.min(Math.max(Number(data?.first ?? 20), 1), 100);
      const afterRaw = data?.after;
      const afterId = afterRaw && Types.ObjectId.isValid(afterRaw) ? new Types.ObjectId(afterRaw) : null;

      const batchSize = first + 1;
      const collected: Array<{ role: any; unit: any }> = [];
      let lastId: Types.ObjectId | null = afterId;

      while (collected.length < batchSize) {
        const query: any = { role: 'HEAD' };
        if (lastId) {
          query._id = { $lt: lastId };
        }

        const roles = await this.memberUnitRoleModel
          .find(query)
          .sort({ _id: -1 })
          .limit(batchSize)
          .lean();

        if (roles.length === 0) break;

        const unitIds = Array.from(new Set(roles.map((r: any) => r.unitId.toString())));
        const units = await this.organizationUnitModel
          .find({ _id: { $in: unitIds.map((id: string) => new Types.ObjectId(id)) }, status })
          .select({ _id: 1, name: 1, headId: 1 })
          .lean();
        const unitActiveSet = new Set(units.map((u: any) => u._id.toString()));
        const unitById = new Map(units.map((u: any) => [u._id.toString(), u] as const));

        for (const r of roles) {
          lastId = new Types.ObjectId(r._id?.toString?.() ?? String(r._id));
          if (!unitActiveSet.has(r.unitId.toString())) continue;
          const unit = unitById.get(r.unitId.toString());
          if (!unit) continue;
          collected.push({ role: r, unit });
          if (collected.length >= batchSize) break;
        }

        if (roles.length < batchSize) {
          if (collected.length >= batchSize) break;
        }
      }

      if (collected.length === 0) {
        const result = { success: true, edges: [], pageInfo: { hasNextPage: false, endCursor: null } };
        channel.ack(originalMsg);
        return result;
      }

      const hasNextPage = collected.length > first;
      const slice = collected.slice(0, first);
      const edges = slice.map(({ role, unit }) => ({
        cursor: role._id.toString(),
        node: {
          headId: role.memberId.toString(),
          organizationUnitId: role.unitId.toString(),
          organizationUnitName: unit.name,
        },
      }));
      const endCursor = edges.length > 0 ? edges[edges.length - 1].cursor : null;
      const result = { success: true, edges, pageInfo: { hasNextPage, endCursor } };
      channel.ack(originalMsg);
      return result;
    } catch (error) {
      console.error('Error in listHeads:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }

  @MessagePattern('org.setWorkspaceId')
  async setWorkspaceId(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const unitId = data?.unitId;
      const workspaceId = data?.workspaceId;
      if (!unitId || !workspaceId || !Types.ObjectId.isValid(unitId) || !Types.ObjectId.isValid(workspaceId)) {
        const result = { success: false, error: 'Invalid unitId or workspaceId' };
        channel.ack(originalMsg);
        return result;
      }
      const updated = await this.organizationUnitModel.findByIdAndUpdate(
        unitId,
        { workspaceId: new Types.ObjectId(workspaceId) },
        { new: true }
      );
      if (!updated) {
        const result = { success: false, error: 'Organization unit not found' };
        channel.ack(originalMsg);
        return result;
      }
      const result = { success: true };
      channel.ack(originalMsg);
      return result;
    } catch (error) {
      console.error('Error in setWorkspaceId:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }
}