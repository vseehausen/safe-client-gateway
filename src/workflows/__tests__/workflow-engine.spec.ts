import { Test, TestingModule } from '@nestjs/testing';
import { HttpModule } from '@nestjs/axios';
import { WorkflowEngine } from '../engine/workflow-engine';
import { NodeExecutor } from '../engine/node-executor';
import { WorkflowMetrics } from '../engine/workflow-metrics';
import { DataSourceExecutor } from '../engine/executors/datasource.executor';
import { TransformExecutor } from '../engine/executors/transform.executor';
import { CacheModule } from '@/datasources/cache/cache.module';
import type { Workflow } from '../schemas/workflow.schema';

describe('WorkflowEngine', () => {
  let engine: WorkflowEngine;
  let nodeExecutor: NodeExecutor;
  let metrics: WorkflowMetrics;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        HttpModule.register({ timeout: 30000 }),
        CacheModule,
      ],
      providers: [
        WorkflowEngine,
        NodeExecutor,
        WorkflowMetrics,
        DataSourceExecutor,
        TransformExecutor,
        // ... other executors would be added here
      ],
    }).compile();

    engine = module.get<WorkflowEngine>(WorkflowEngine);
    nodeExecutor = module.get<NodeExecutor>(NodeExecutor);
    metrics = module.get<WorkflowMetrics>(WorkflowMetrics);
  });

  it('should be defined', () => {
    expect(engine).toBeDefined();
    expect(nodeExecutor).toBeDefined();
    expect(metrics).toBeDefined();
  });

  describe('workflow registration', () => {
    it('should register a valid workflow', () => {
      const workflow: Workflow = {
        id: 'test-workflow',
        name: 'Test Workflow',
        version: '1.0.0',
        input: {
          parameters: [
            { name: 'input', type: 'string', required: true }
          ]
        },
        output: {},
        nodes: [
          {
            id: 'transform-node',
            type: 'transform',
            config: {
              operations: [
                {
                  type: 'map',
                  config: {
                    mapping: {
                      output: { field: 'input' }
                    }
                  }
                }
              ]
            }
          }
        ],
        connections: [],
        entryPoint: 'transform-node',
        exitPoints: ['transform-node']
      };

      expect(() => engine.registerWorkflow(workflow)).not.toThrow();
      expect(engine.listWorkflows()).toContain('test-workflow');
    });

    it('should retrieve registered workflow', () => {
      const workflow: Workflow = {
        id: 'retrieve-test',
        name: 'Retrieve Test',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [],
        connections: [],
        entryPoint: 'test',
        exitPoints: ['test']
      };

      engine.registerWorkflow(workflow);
      const retrieved = engine.getWorkflow('retrieve-test');
      
      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe('retrieve-test');
      expect(retrieved?.name).toBe('Retrieve Test');
    });
  });

  describe('workflow execution', () => {
    beforeEach(() => {
      const simpleWorkflow: Workflow = {
        id: 'simple-transform',
        name: 'Simple Transform',
        version: '1.0.0',
        input: {
          parameters: [
            { name: 'value', type: 'string', required: true }
          ]
        },
        output: {},
        nodes: [
          {
            id: 'uppercase',
            type: 'transform',
            config: {
              operations: [
                {
                  type: 'map',
                  config: {
                    mapping: {
                      result: {
                        field: 'value',
                        transform: { type: 'string' }
                      }
                    }
                  }
                }
              ]
            }
          }
        ],
        connections: [],
        entryPoint: 'uppercase',
        exitPoints: ['uppercase']
      };

      engine.registerWorkflow(simpleWorkflow);
    });

    it('should execute simple workflow successfully', async () => {
      const result = await engine.executeWorkflow('simple-transform', { 
        value: 'hello world' 
      });

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.metrics.executionTime).toBeGreaterThan(0);
    });

    it('should handle workflow not found', async () => {
      const result = await engine.executeWorkflow('non-existent', {});
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('Workflow not found');
    });

    it('should track execution metrics', async () => {
      await engine.executeWorkflow('simple-transform', { value: 'test' });
      
      const workflowMetrics = engine.getMetrics('simple-transform');
      expect(workflowMetrics).toBeDefined();
      expect(workflowMetrics.stats.totalExecutions).toBeGreaterThan(0);
    });
  });

  describe('workflow management', () => {
    it('should list all registered workflows', () => {
      const workflow1: Workflow = {
        id: 'workflow-1',
        name: 'First',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [],
        connections: [],
        entryPoint: 'test',
        exitPoints: ['test']
      };

      const workflow2: Workflow = {
        id: 'workflow-2', 
        name: 'Second',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [],
        connections: [],
        entryPoint: 'test',
        exitPoints: ['test']
      };

      engine.registerWorkflow(workflow1);
      engine.registerWorkflow(workflow2);

      const workflows = engine.listWorkflows();
      expect(workflows).toContain('workflow-1');
      expect(workflows).toContain('workflow-2');
    });

    it('should remove workflows', () => {
      const workflow: Workflow = {
        id: 'to-be-removed',
        name: 'Remove Me',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [],
        connections: [],
        entryPoint: 'test',
        exitPoints: ['test']
      };

      engine.registerWorkflow(workflow);
      expect(engine.listWorkflows()).toContain('to-be-removed');

      const removed = engine.removeWorkflow('to-be-removed');
      expect(removed).toBe(true);
      expect(engine.listWorkflows()).not.toContain('to-be-removed');
    });

    it('should clear all workflows', () => {
      const workflow: Workflow = {
        id: 'test-clear',
        name: 'Clear Test',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [],
        connections: [],
        entryPoint: 'test',
        exitPoints: ['test']
      };

      engine.registerWorkflow(workflow);
      expect(engine.listWorkflows()).toContain('test-clear');

      engine.clearWorkflows();
      expect(engine.listWorkflows()).toHaveLength(0);
    });
  });

  describe('error handling', () => {
    it('should handle invalid workflow configuration', async () => {
      const invalidWorkflow: any = {
        id: 'invalid',
        name: 'Invalid Workflow',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [
          {
            id: 'missing-node',
            type: 'transform',
            config: {} // Invalid config - no operations
          }
        ],
        connections: [],
        entryPoint: 'missing-node',
        exitPoints: ['missing-node']
      };

      engine.registerWorkflow(invalidWorkflow);
      const result = await engine.executeWorkflow('invalid', {});
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should handle circular dependencies', () => {
      const circularWorkflow: any = {
        id: 'circular',
        name: 'Circular Workflow',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [
          { id: 'node-a', type: 'transform', config: { operations: [] } },
          { id: 'node-b', type: 'transform', config: { operations: [] } }
        ],
        connections: [
          { from: 'node-a', to: 'node-b' },
          { from: 'node-b', to: 'node-a' }  // Creates circular dependency
        ],
        entryPoint: 'node-a',
        exitPoints: ['node-b']
      };

      engine.registerWorkflow(circularWorkflow);
      
      // Should detect circular dependency during execution
      expect(async () => {
        await engine.executeWorkflow('circular', {});
      }).rejects.toThrow();
    });
  });

  describe('event handling', () => {
    it('should emit workflow events', async () => {
      const events: string[] = [];
      
      engine.on('workflowStarted', () => events.push('started'));
      engine.on('workflowCompleted', () => events.push('completed'));
      engine.on('workflowFailed', () => events.push('failed'));

      const workflow: Workflow = {
        id: 'event-test',
        name: 'Event Test',
        version: '1.0.0',
        input: { parameters: [] },
        output: {},
        nodes: [
          {
            id: 'simple',
            type: 'transform', 
            config: {
              operations: [
                {
                  type: 'map',
                  config: { mapping: { result: { value: 'success' } } }
                }
              ]
            }
          }
        ],
        connections: [],
        entryPoint: 'simple',
        exitPoints: ['simple']
      };

      engine.registerWorkflow(workflow);
      await engine.executeWorkflow('event-test', {});

      expect(events).toContain('started');
      expect(events).toContain('completed');
    });
  });
});