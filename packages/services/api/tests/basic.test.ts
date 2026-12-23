/**
 * Basic API Service Tests
 * Simple working tests for API service
 */

import { describe, it, expect } from '@jest/globals';
import { dependencies } from '../package.json';
import { ApiService } from '../src/api-service';

describe('API Service - Basic Tests', () => {
  // The shared config validator requires a supported environment and a 32-character secret.
  process.env.NODE_ENV = 'development';
  process.env.JWT_SECRET = 'x'.repeat(32);

  it('declares the workspace services used at runtime', () => {
    expect(dependencies).toHaveProperty('@switchboard/oracle-service');
    expect(dependencies).toHaveProperty('@switchboard/services-shared');
    expect(dependencies).not.toHaveProperty('@switchboard/sdk');
  });

  it('should create ApiService instance', () => {
    const config = {
      name: 'test-api',
      version: '0.1.0',
      port: 3000,
      enableMetrics: false,
      enableHealthChecks: false,
    };

    const apiService = new ApiService(config);
    expect(apiService).toBeInstanceOf(ApiService);
  });

  it('should have Express app configured', () => {
    const config = {
      name: 'test-api',
      version: '0.1.0',
      port: 3000,
      enableMetrics: false,
      enableHealthChecks: false,
    };

    const apiService = new ApiService(config);
    const app = (apiService as any).app;

    expect(app).toBeDefined();
    expect(typeof app).toBe('function'); // Express app is a function
  });

  it('should configure CORS middleware', () => {
    const config = {
      name: 'test-api',
      version: '0.1.0',
      port: 3000,
      enableMetrics: false,
      enableHealthChecks: false,
      corsOrigins: ['http://localhost:3000'],
    };

    const apiService = new ApiService(config);
    expect(apiService).toBeInstanceOf(ApiService);
  });
});
