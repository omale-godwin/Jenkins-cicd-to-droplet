import { Injectable, Logger } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { GlobalSearchResponse, SearchMember, SearchOrganization } from '../shared/interfaces/auth.interfaces';

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    @Inject('RABBITMQ_SERVICE') private rabbitClient: ClientProxy,
  ) {}

  async globalSearch(query: string, limit: number = 10): Promise<GlobalSearchResponse> {
    try {
      const searchResults = await this.rabbitClient.send('search.global', {
        query,
        limit,
        correlationId: this.generateCorrelationId(),
      }).toPromise();

      const members: SearchMember[] = searchResults.members || [];
      const organizations: SearchOrganization[] = searchResults.organizations || [];

      return {
        members,
        organizations,
        totalCount: members.length + organizations.length,
      };
    } catch (error) {
      this.logger.error('Global search failed', error);
      return {
        members: [],
        organizations: [],
        totalCount: 0,
      };
    }
  }

  private generateCorrelationId(): string {
    return `search_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
