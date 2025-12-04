import { Injectable, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout, retry } from 'rxjs';

@Injectable()
export class AuthRpcService {
  private readonly authRpcTimeoutMs = Number(process.env.AUTH_RPC_TIMEOUT_MS ?? 20000);
  private readonly authRpcRetryAttempts = Number(process.env.AUTH_RPC_RETRY_ATTEMPTS ?? 2);
  private readonly authRpcRetryDelayMs = Number(process.env.AUTH_RPC_RETRY_DELAY_MS ?? 300);

  constructor(
    @Inject('AUTH_RABBITMQ_SERVICE') private readonly authClient: ClientProxy,
  ) {}

  async send<T = any>(pattern: string, data: any, opts?: { timeoutMs?: number; retryCount?: number; retryDelayMs?: number }): Promise<T> {
    const timeoutMs = opts?.timeoutMs ?? this.authRpcTimeoutMs;
    const retryCount = opts?.retryCount ?? this.authRpcRetryAttempts;
    const retryDelayMs = opts?.retryDelayMs ?? this.authRpcRetryDelayMs;

    const obs = this.authClient.send(pattern, data).pipe(timeout(timeoutMs));
    const piped = retryCount > 0 ? obs.pipe(retry({ count: retryCount, delay: retryDelayMs })) : obs;
    return await firstValueFrom(piped);
  }
}
