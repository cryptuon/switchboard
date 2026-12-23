import { createHash } from 'crypto';
import { Response } from 'express';
import { AuthMiddleware, AuthRequest } from '../src/auth/auth-middleware';
import { APIKey, JWTManager } from '../src/auth/jwt-manager';
import { ConfigManager } from '../src/config/config-manager';
import { Logger } from '../src/logging/logger';

describe('API key authentication', () => {
  const log = jest.fn();
  const logger = {
    debug: log,
    info: log,
    warn: log,
    error: log,
  } as unknown as Logger;
  const manager = new JWTManager(
    {
      secretKey: 'x'.repeat(32),
      issuer: 'test',
      expiresIn: '15m',
      refreshExpiresIn: '7d',
      saltRounds: 4,
    },
    logger
  );

  async function issue(useAdapter = false) {
    const { apiKey, keyData } = await manager.generateAPIKey('owner', 'test', [
      'read',
    ]);
    const keys = new Map([[keyData.id, keyData]]);
    const lookup = jest.fn(
      async (id: string): Promise<APIKey | null> => keys.get(id) ?? null
    );
    const authenticate = new AuthMiddleware({
      jwtManager: manager,
      logger,
      ...(useAdapter
        ? {
            apiKeyStorage: {
              async findOne<T>(
                collection: string,
                filter: Record<string, string>
              ) {
                expect(collection).toBe('api_keys');
                expect(filter).toEqual({ id: keyData.id });
                return (await lookup(filter.id)) as T | null;
              },
            },
          }
        : { getAPIKeyById: lookup }),
    }).authenticate({ permissions: ['read'] });

    async function request(value: string) {
      const req = {
        headers: { authorization: 'ApiKey ' + value },
        get: jest.fn(),
      } as unknown as AuthRequest;
      const status = jest.fn().mockReturnThis();
      const next = jest.fn();
      await authenticate(
        req,
        { status, json: jest.fn() } as unknown as Response,
        next
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain(value);
      return { user: req.user, status, next };
    }
    return { apiKey, keyData, request, lookup };
  }

  it.each([true, false])(
    'authenticates by public ID with document adapter=%s',
    async useAdapter => {
      const { apiKey, keyData, request, lookup } = await issue(useAdapter);
      const { user, next } = await request(apiKey);
      expect(next).toHaveBeenCalledTimes(1);
      expect(user).toMatchObject({
        userId: 'owner',
        authType: 'apikey',
        apiKeyId: keyData.id,
        permissions: ['read'],
      });
      expect(lookup).toHaveBeenCalledWith(keyData.id);
      expect(JSON.stringify(keyData)).not.toContain(apiKey);
      expect(keyData.keyHash).toBe(
        createHash('sha256').update(apiKey).digest('hex')
      );
    }
  );

  it.each(['wrong', 'revoked', 'expired'])('rejects a %s key', async reason => {
    const { apiKey, keyData, request, lookup } = await issue();
    if (reason === 'revoked') keyData.isActive = false;
    if (reason === 'expired') keyData.expiresAt = new Date(0);
    const wrong = apiKey.slice(0, -1) + (apiKey.endsWith('0') ? '1' : '0');
    const { status, next } = await request(reason === 'wrong' ? wrong : apiKey);
    expect(lookup).toHaveBeenCalledWith(keyData.id);
    expect(status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

it.each([undefined, 'short'])('rejects JWT_SECRET=%s at startup', secret => {
  const previous = process.env.JWT_SECRET;
  try {
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
    expect(() => new ConfigManager('test')).toThrow(
      'JWT_SECRET is required (>= 32 chars)'
    );
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});
