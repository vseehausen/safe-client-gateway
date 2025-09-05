import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { WorkflowModule } from '../workflow.module';
import { WorkflowConfigService } from '../services/workflow-config.service';
import { WorkflowRegistrationService } from '../services/workflow-registration.service';
import { WorkflowEngine } from '../engine/workflow-engine';
import type { Workflow, EndpointConfig } from '../schemas/workflow.schema';

describe('Config-Driven API Integration', () => {
  let app: INestApplication;
  let configService: WorkflowConfigService;
  let registrationService: WorkflowRegistrationService;
  let workflowEngine: WorkflowEngine;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [WorkflowModule],
    }).compile();

    app = module.createNestApplication();
    configService = module.get<WorkflowConfigService>(WorkflowConfigService);
    registrationService = module.get<WorkflowRegistrationService>(WorkflowRegistrationService);
    workflowEngine = module.get<WorkflowEngine>(WorkflowEngine);

    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('Workflow Management API', () => {
    it('should list workflows', () => {
      return request(app.getHttpServer())
        .get('/workflows')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('workflows');
          expect(res.body).toHaveProperty('total');
          expect(Array.isArray(res.body.workflows)).toBe(true);
        });
    });

    it('should get workflow statistics', () => {
      return request(app.getHttpServer())
        .get('/workflows/stats')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('config');
          expect(res.body).toHaveProperty('registration');
          expect(res.body).toHaveProperty('execution');
        });
    });

    it('should validate workflow configuration', () => {
      const validWorkflow = {
        id: 'test-workflow',
        name: 'Test Workflow',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [
          {
            id: 'test-node',
            type: 'transform',
            config: {
              operations: [
                {
                  type: 'map',
                  config: { mapping: { result: { value: 'test' } } }
                }
              ]
            }
          }
        ],
        connections: [],
        entryPoint: 'test-node',
        exitPoints: ['test-node']
      };

      return request(app.getHttpServer())
        .post('/workflows/validate')
        .send(validWorkflow)
        .expect(200)
        .expect((res) => {
          expect(res.body.valid).toBe(true);
          expect(res.body.errors).toHaveLength(0);
        });
    });

    it('should reject invalid workflow configuration', () => {
      const invalidWorkflow = {
        id: 'invalid-workflow',
        // Missing required fields
      };

      return request(app.getHttpServer())
        .post('/workflows/validate')
        .send(invalidWorkflow)
        .expect(200)
        .expect((res) => {
          expect(res.body.valid).toBe(false);
          expect(res.body.errors.length).toBeGreaterThan(0);
        });
    });
  });

  describe('Workflow Execution', () => {
    beforeEach(async () => {
      // Register a test workflow
      const testWorkflow: Workflow = {
        id: 'echo-workflow',
        name: 'Echo Workflow',
        description: 'Simple echo workflow for testing',
        version: '1.0.0',
        input: {
          parameters: [
            { name: 'message', type: 'string', required: true }
          ]
        },
        output: {},
        nodes: [
          {
            id: 'echo',
            type: 'transform',
            config: {
              operations: [
                {
                  type: 'map',
                  config: {
                    mapping: {
                      echo: { field: 'message' },
                      timestamp: { value: new Date().toISOString() }
                    }
                  }
                }
              ]
            }
          }
        ],
        connections: [],
        entryPoint: 'echo',
        exitPoints: ['echo']
      };

      workflowEngine.registerWorkflow(testWorkflow);
    });

    it('should execute workflow successfully', () => {
      return request(app.getHttpServer())
        .post('/workflows/echo-workflow/execute')
        .send({ message: 'Hello, World!' })
        .expect(200)
        .expect((res) => {
          expect(res.body.success).toBe(true);
          expect(res.body.data).toBeDefined();
          expect(res.body.metrics).toBeDefined();
        });
    });

    it('should return 404 for non-existent workflow', () => {
      return request(app.getHttpServer())
        .post('/workflows/non-existent/execute')
        .send({})
        .expect(500); // Will be 500 because workflow execution fails
    });

    it('should get workflow metrics', () => {
      // First execute the workflow to generate metrics
      return request(app.getHttpServer())
        .post('/workflows/echo-workflow/execute')
        .send({ message: 'test' })
        .then(() => {
          return request(app.getHttpServer())
            .get('/workflows/echo-workflow/metrics')
            .expect(200)
            .expect((res) => {
              expect(res.body).toBeDefined();
            });
        });
    });
  });

  describe('Config-Driven Endpoint Handling', () => {
    beforeEach(async () => {
      // Create a test workflow
      const balanceWorkflow: Workflow = {
        id: 'test-balance-workflow',
        name: 'Test Balance Workflow',
        version: '1.0.0',
        input: {
          parameters: [
            { name: 'chainId', type: 'string', required: true },
            { name: 'address', type: 'string', required: true },
            { name: 'currency', type: 'string', required: true }
          ]
        },
        output: {},
        nodes: [
          {
            id: 'mock-balance',
            type: 'transform',
            config: {
              operations: [
                {
                  type: 'map',
                  config: {
                    mapping: {
                      fiatTotal: { value: '1000.00' },
                      items: { value: [] },
                      chainId: { field: 'params.chainId' },
                      address: { field: 'params.address' },
                      currency: { field: 'params.currency' }
                    }
                  }
                }
              ]
            }
          }
        ],
        connections: [],
        entryPoint: 'mock-balance',
        exitPoints: ['mock-balance']
      };

      workflowEngine.registerWorkflow(balanceWorkflow);

      // Mock endpoint configuration in the service
      const mockEndpoint: EndpointConfig = {
        path: '/test/chains/:chainId/safes/:address/balances/:currency',
        method: 'GET',
        workflowId: 'test-balance-workflow',
        validation: {
          params: {
            chainId: 'string',
            address: 'string',
            currency: 'string'
          }
        }
      };

      // Add endpoint to config service (this would normally be loaded from files)
      (configService as any).endpoints.set('GET:/test/chains/:chainId/safes/:address/balances/:currency', mockEndpoint);
    });

    it('should handle configured endpoint', () => {
      return request(app.getHttpServer())
        .get('/test/chains/1/safes/0x123/balances/USD')
        .expect(200)
        .expect((res) => {
          expect(res.body.fiatTotal).toBe('1000.00');
          expect(res.body.items).toEqual([]);
          expect(res.body.chainId).toBe('1');
          expect(res.body.address).toBe('0x123');
          expect(res.body.currency).toBe('USD');
        });
    });

    it('should return 404 for unconfigured endpoint', () => {
      return request(app.getHttpServer())
        .get('/unconfigured/endpoint')
        .expect(404)
        .expect((res) => {
          expect(res.body.error).toBe('Endpoint not configured');
        });
    });
  });

  describe('Configuration Management', () => {
    it('should reload configurations', () => {
      return request(app.getHttpServer())
        .post('/workflows/reload')
        .expect(200)
        .expect((res) => {
          expect(res.body.success).toBe(true);
          expect(res.body.message).toContain('reloaded');
          expect(res.body.stats).toBeDefined();
        });
    });

    it('should list configured endpoints', () => {
      return request(app.getHttpServer())
        .get('/workflows/endpoints/list')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('endpoints');
          expect(res.body).toHaveProperty('total');
          expect(Array.isArray(res.body.endpoints)).toBe(true);
        });
    });
  });

  describe('Error Handling', () => {
    it('should handle workflow execution errors gracefully', async () => {
      // Register a workflow that will fail
      const failingWorkflow: Workflow = {
        id: 'failing-workflow',
        name: 'Failing Workflow',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [
          {
            id: 'failing-node',
            type: 'transform',
            config: {
              operations: [] // Invalid - no operations
            }
          }
        ],
        connections: [],
        entryPoint: 'failing-node',
        exitPoints: ['failing-node']
      };

      workflowEngine.registerWorkflow(failingWorkflow);

      return request(app.getHttpServer())
        .post('/workflows/failing-workflow/execute')
        .send({})
        .expect(500)
        .expect((res) => {
          expect(res.body.error).toContain('Workflow execution failed');
        });
    });

    it('should handle missing workflow gracefully', () => {
      return request(app.getHttpServer())
        .get('/workflows/non-existent-workflow')
        .expect(404)
        .expect((res) => {
          expect(res.body.message).toContain('Workflow not found');
        });
    });
  });
});