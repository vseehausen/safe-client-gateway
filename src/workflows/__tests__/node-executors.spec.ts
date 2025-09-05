import { Test, TestingModule } from '@nestjs/testing';
import { HttpModule, HttpService } from '@nestjs/axios';
import { of } from 'rxjs';
import { DataSourceExecutor } from '../engine/executors/datasource.executor';
import { TransformExecutor } from '../engine/executors/transform.executor';
import { FilterExecutor } from '../engine/executors/filter.executor';
import { AggregateExecutor } from '../engine/executors/aggregate.executor';
import { WorkflowExecutionContext } from '../engine/workflow-execution-context';
import { ICacheService } from '@/datasources/cache/cache.service.interface';
import type { DataSourceNode, TransformNode, FilterNode, AggregateNode } from '../schemas/workflow.schema';

describe('Node Executors', () => {
  let dataSourceExecutor: DataSourceExecutor;
  let transformExecutor: TransformExecutor;
  let filterExecutor: FilterExecutor;
  let aggregateExecutor: AggregateExecutor;
  let httpService: HttpService;
  let cacheService: ICacheService;
  let context: WorkflowExecutionContext;

  beforeEach(async () => {
    const mockCacheService = {
      get: jest.fn(),
      set: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [HttpModule],
      providers: [
        DataSourceExecutor,
        TransformExecutor,
        FilterExecutor,
        AggregateExecutor,
        {
          provide: ICacheService,
          useValue: mockCacheService,
        },
      ],
    }).compile();

    dataSourceExecutor = module.get<DataSourceExecutor>(DataSourceExecutor);
    transformExecutor = module.get<TransformExecutor>(TransformExecutor);
    filterExecutor = module.get<FilterExecutor>(FilterExecutor);
    aggregateExecutor = module.get<AggregateExecutor>(AggregateExecutor);
    httpService = module.get<HttpService>(HttpService);
    cacheService = module.get<ICacheService>(ICacheService);

    // Mock workflow for context
    const mockWorkflow = {
      id: 'test-workflow',
      name: 'Test Workflow',
      version: '1.0.0',
      input: { parameters: [] },
      output: {},
      nodes: [],
      connections: [],
      entryPoint: 'test',
      exitPoints: ['test']
    };

    context = new WorkflowExecutionContext(mockWorkflow, {
      chainId: '1',
      address: '0x123',
      currency: 'USD'
    });
  });

  describe('DataSourceExecutor', () => {
    it('should execute HTTP request successfully', async () => {
      const node: DataSourceNode = {
        id: 'test-datasource',
        type: 'datasource',
        config: {
          provider: 'test-provider',
          endpoint: 'https://api.test.com/data/{chainId}',
          method: 'GET',
          params: {
            dynamic: {
              chainId: 'chainId'
            }
          }
        }
      };

      const mockResponse = { data: { result: 'success' } };
      jest.spyOn(httpService, 'request').mockReturnValue(of(mockResponse));

      const result = await dataSourceExecutor.execute(
        node,
        { chainId: '1' },
        context
      );

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ result: 'success' });
      expect(result.cacheHit).toBe(false);
    });

    it('should use cached data when available', async () => {
      const node: DataSourceNode = {
        id: 'cached-datasource',
        type: 'datasource',
        config: {
          provider: 'test-provider',
          endpoint: 'https://api.test.com/data',
          method: 'GET'
        },
        cache: {
          enabled: true,
          ttl: 300,
          key: 'test-cache-key',
          strategy: 'cache-first'
        }
      };

      const cachedData = { cached: true };
      jest.spyOn(cacheService, 'get').mockResolvedValue(JSON.stringify(cachedData));

      const result = await dataSourceExecutor.execute(node, {}, context);

      expect(result.cacheHit).toBe(true);
      expect(result.data).toEqual(cachedData);
    });

    it('should validate node configuration', () => {
      const validNode: DataSourceNode = {
        id: 'valid-node',
        type: 'datasource',
        config: {
          provider: 'test-provider',
          endpoint: 'https://api.test.com'
        }
      };

      const invalidNode: DataSourceNode = {
        id: 'invalid-node',
        type: 'datasource',
        config: {
          provider: '',
          endpoint: ''
        }
      };

      expect(dataSourceExecutor.validate(validNode)).toBe(true);
      expect(() => dataSourceExecutor.validate(invalidNode)).toThrow();
    });
  });

  describe('TransformExecutor', () => {
    it('should execute map transformation', async () => {
      const node: TransformNode = {
        id: 'transform-map',
        type: 'transform',
        config: {
          operations: [
            {
              type: 'map',
              config: {
                mapping: {
                  newField: { field: 'originalField' },
                  staticField: { value: 'static value' },
                  transformedField: {
                    field: 'numberField',
                    transform: { type: 'string' }
                  }
                }
              }
            }
          ]
        }
      };

      const inputData = {
        originalField: 'original value',
        numberField: 42,
        ignoredField: 'ignored'
      };

      const result = await transformExecutor.execute(node, inputData, context);

      expect(result.data).toEqual({
        newField: 'original value',
        staticField: 'static value',
        transformedField: '42'
      });
    });

    it('should execute filter transformation', async () => {
      const node: TransformNode = {
        id: 'transform-filter',
        type: 'transform',
        config: {
          operations: [
            {
              type: 'filter',
              config: {
                conditions: [
                  {
                    field: 'active',
                    operator: 'eq',
                    value: true
                  }
                ]
              }
            }
          ]
        }
      };

      const inputData = [
        { id: 1, active: true, name: 'Active Item' },
        { id: 2, active: false, name: 'Inactive Item' },
        { id: 3, active: true, name: 'Another Active Item' }
      ];

      const result = await transformExecutor.execute(node, inputData, context);

      expect(result.data).toHaveLength(2);
      expect(result.data.every((item: any) => item.active)).toBe(true);
    });

    it('should execute sort transformation', async () => {
      const node: TransformNode = {
        id: 'transform-sort',
        type: 'transform',
        config: {
          operations: [
            {
              type: 'sort',
              config: {
                fields: 'value',
                orders: 'desc'
              }
            }
          ]
        }
      };

      const inputData = [
        { id: 1, value: 10 },
        { id: 2, value: 30 },
        { id: 3, value: 20 }
      ];

      const result = await transformExecutor.execute(node, inputData, context);

      expect(result.data[0].value).toBe(30);
      expect(result.data[1].value).toBe(20);
      expect(result.data[2].value).toBe(10);
    });

    it('should validate transform operations', () => {
      const validNode: TransformNode = {
        id: 'valid-transform',
        type: 'transform',
        config: {
          operations: [
            {
              type: 'map',
              config: { mapping: { test: { field: 'test' } } }
            }
          ]
        }
      };

      const invalidNode: TransformNode = {
        id: 'invalid-transform',
        type: 'transform',
        config: {
          operations: []
        }
      };

      expect(transformExecutor.validate(validNode)).toBe(true);
      expect(() => transformExecutor.validate(invalidNode)).toThrow();
    });
  });

  describe('FilterExecutor', () => {
    it('should filter data based on conditions', async () => {
      const node: FilterNode = {
        id: 'filter-node',
        type: 'filter',
        config: {
          conditions: [
            {
              field: 'status',
              operator: 'eq',
              value: 'active'
            },
            {
              field: 'score',
              operator: 'gt',
              value: 50
            }
          ],
          logic: 'and'
        }
      };

      const inputData = [
        { id: 1, status: 'active', score: 60 },    // Should pass
        { id: 2, status: 'active', score: 40 },    // Should fail (score too low)
        { id: 3, status: 'inactive', score: 70 },  // Should fail (wrong status)
        { id: 4, status: 'active', score: 80 }     // Should pass
      ];

      const result = await filterExecutor.execute(node, inputData, context);

      expect(result.data).toHaveLength(2);
      expect(result.data.map((item: any) => item.id)).toEqual([1, 4]);
    });

    it('should handle OR logic in conditions', async () => {
      const node: FilterNode = {
        id: 'filter-or',
        type: 'filter',
        config: {
          conditions: [
            { field: 'priority', operator: 'eq', value: 'high' },
            { field: 'urgent', operator: 'eq', value: true }
          ],
          logic: 'or'
        }
      };

      const inputData = [
        { id: 1, priority: 'high', urgent: false },  // Should pass (high priority)
        { id: 2, priority: 'low', urgent: true },    // Should pass (urgent)
        { id: 3, priority: 'low', urgent: false }    // Should fail
      ];

      const result = await filterExecutor.execute(node, inputData, context);

      expect(result.data).toHaveLength(2);
      expect(result.data.map((item: any) => item.id)).toEqual([1, 2]);
    });

    it('should filter single items', async () => {
      const node: FilterNode = {
        id: 'filter-single',
        type: 'filter',
        config: {
          conditions: [
            { field: 'valid', operator: 'eq', value: true }
          ]
        }
      };

      const validItem = { id: 1, valid: true };
      const invalidItem = { id: 2, valid: false };

      const validResult = await filterExecutor.execute(node, validItem, context);
      const invalidResult = await filterExecutor.execute(node, invalidItem, context);

      expect(validResult.data).toEqual(validItem);
      expect(invalidResult.data).toBeNull();
    });
  });

  describe('AggregateExecutor', () => {
    it('should execute merge aggregation', async () => {
      const node: AggregateNode = {
        id: 'aggregate-merge',
        type: 'aggregate',
        config: {
          strategy: 'merge'
        }
      };

      const inputData = [
        { a: 1, b: 2 },
        { b: 3, c: 4 },
        { c: 5, d: 6 }
      ];

      const result = await aggregateExecutor.execute(node, inputData, context);

      expect(result.data).toEqual({ a: 1, b: 3, c: 5, d: 6 });
    });

    it('should execute sum aggregation', async () => {
      const node: AggregateNode = {
        id: 'aggregate-sum',
        type: 'aggregate',
        config: {
          strategy: 'sum',
          fields: ['value', 'count']
        }
      };

      const inputData = [
        { value: 10, count: 1 },
        { value: 20, count: 2 },
        { value: 30, count: 3 }
      ];

      const result = await aggregateExecutor.execute(node, inputData, context);

      expect(result.data).toEqual({
        value: 60,
        count: 6
      });
    });

    it('should execute concat aggregation', async () => {
      const node: AggregateNode = {
        id: 'aggregate-concat',
        type: 'aggregate',
        config: {
          strategy: 'concat'
        }
      };

      const inputData = [
        [1, 2, 3],
        [4, 5],
        [6]
      ];

      const result = await aggregateExecutor.execute(node, inputData, context);

      expect(result.data).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('should calculate average', async () => {
      const node: AggregateNode = {
        id: 'aggregate-avg',
        type: 'aggregate',
        config: {
          strategy: 'average',
          fields: ['score']
        }
      };

      const inputData = [
        { score: 80 },
        { score: 90 },
        { score: 70 }
      ];

      const result = await aggregateExecutor.execute(node, inputData, context);

      expect(result.data).toEqual({ score: 80 });
    });
  });
});