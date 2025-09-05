import { z } from 'zod';

// Base node types for Flow Based Programming
export const NodeTypeSchema = z.enum([
  'datasource',
  'transform',
  'aggregate',
  'filter',
  'cache',
  'merge',
  'split',
  'conditional',
]);

// Connection between nodes
export const ConnectionSchema = z.object({
  from: z.string(), // Source node ID
  to: z.string(),   // Target node ID
  port: z.string().optional(), // Port name for multi-output nodes
});

// Base node configuration
export const BaseNodeSchema = z.object({
  id: z.string(),
  type: NodeTypeSchema,
  name: z.string().optional(),
  description: z.string().optional(),
});

// Data source node configuration
export const DataSourceNodeSchema = BaseNodeSchema.extend({
  type: z.literal('datasource'),
  config: z.object({
    provider: z.string(), // 'zerion', 'safe-api', 'coingecko', etc.
    endpoint: z.string(),
    method: z.enum(['GET', 'POST', 'PUT', 'DELETE']).default('GET'),
    headers: z.record(z.string()).optional(),
    params: z.object({
      static: z.record(z.any()).optional(), // Static parameters
      dynamic: z.record(z.string()).optional(), // Parameters from input data
    }).optional(),
    timeout: z.number().optional(),
    retries: z.number().default(3),
    backoff: z.number().default(1000),
  }),
  cache: z.object({
    enabled: z.boolean().default(true),
    ttl: z.number().default(300), // 5 minutes default
    key: z.string(), // Cache key template
    strategy: z.enum(['cache-first', 'network-first', 'cache-only']).default('cache-first'),
  }).optional(),
});

// Transform node for data transformation
export const TransformNodeSchema = BaseNodeSchema.extend({
  type: z.literal('transform'),
  config: z.object({
    operations: z.array(z.object({
      type: z.enum(['map', 'filter', 'sort', 'group', 'flatten', 'pick', 'omit']),
      config: z.record(z.any()),
    })),
    schema: z.string().optional(), // Zod schema for output validation
  }),
});

// Aggregate node for combining data
export const AggregateNodeSchema = BaseNodeSchema.extend({
  type: z.literal('aggregate'),
  config: z.object({
    strategy: z.enum(['merge', 'concat', 'sum', 'average', 'min', 'max']),
    groupBy: z.string().optional(),
    fields: z.array(z.string()).optional(),
  }),
});

// Filter node for conditional data filtering
export const FilterNodeSchema = BaseNodeSchema.extend({
  type: z.literal('filter'),
  config: z.object({
    conditions: z.array(z.object({
      field: z.string(),
      operator: z.enum(['eq', 'ne', 'gt', 'lt', 'gte', 'lte', 'in', 'nin', 'exists']),
      value: z.any(),
    })),
    logic: z.enum(['and', 'or']).default('and'),
  }),
});

// Cache node for explicit caching
export const CacheNodeSchema = BaseNodeSchema.extend({
  type: z.literal('cache'),
  config: z.object({
    ttl: z.number(),
    key: z.string(),
    strategy: z.enum(['cache-first', 'network-first', 'cache-only']).default('cache-first'),
  }),
});

// Merge node for combining multiple inputs
export const MergeNodeSchema = BaseNodeSchema.extend({
  type: z.literal('merge'),
  config: z.object({
    strategy: z.enum(['object-merge', 'array-concat', 'zip']),
    keys: z.array(z.string()).optional(), // For keyed merging
  }),
});

// Split node for branching data flow
export const SplitNodeSchema = BaseNodeSchema.extend({
  type: z.literal('split'),
  config: z.object({
    branches: z.record(z.object({
      condition: z.object({
        field: z.string(),
        operator: z.enum(['eq', 'ne', 'gt', 'lt', 'gte', 'lte', 'in', 'nin', 'exists']),
        value: z.any(),
      }).optional(), // If no condition, always true
    })),
  }),
});

// Conditional node for if/then logic
export const ConditionalNodeSchema = BaseNodeSchema.extend({
  type: z.literal('conditional'),
  config: z.object({
    condition: z.object({
      field: z.string(),
      operator: z.enum(['eq', 'ne', 'gt', 'lt', 'gte', 'lte', 'in', 'nin', 'exists']),
      value: z.any(),
    }),
    then: z.string(), // Node ID to execute if true
    else: z.string().optional(), // Node ID to execute if false
  }),
});

// Union of all node types
export const NodeSchema = z.discriminatedUnion('type', [
  DataSourceNodeSchema,
  TransformNodeSchema,
  AggregateNodeSchema,
  FilterNodeSchema,
  CacheNodeSchema,
  MergeNodeSchema,
  SplitNodeSchema,
  ConditionalNodeSchema,
]);

// Complete workflow definition
export const WorkflowSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  version: z.string().default('1.0.0'),
  
  // Input/output definitions
  input: z.object({
    schema: z.string().optional(), // Zod schema for validation
    parameters: z.array(z.object({
      name: z.string(),
      type: z.string(),
      required: z.boolean().default(false),
      default: z.any().optional(),
    })),
  }),
  
  output: z.object({
    schema: z.string().optional(), // Zod schema for validation
  }),

  // Workflow nodes and connections
  nodes: z.array(NodeSchema),
  connections: z.array(ConnectionSchema),
  
  // Entry and exit points
  entryPoint: z.string(), // ID of the starting node
  exitPoints: z.array(z.string()), // IDs of nodes that produce final output

  // Workflow-level configuration
  config: z.object({
    timeout: z.number().default(30000), // 30 seconds default
    parallel: z.boolean().default(false), // Allow parallel execution where possible
    errorHandling: z.enum(['fail-fast', 'continue', 'retry']).default('fail-fast'),
    metrics: z.boolean().default(true), // Collect execution metrics
  }).optional(),
});

// API endpoint configuration
export const EndpointConfigSchema = z.object({
  path: z.string(),
  method: z.enum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']).default('GET'),
  workflowId: z.string(),
  
  // HTTP-specific configuration
  validation: z.object({
    params: z.record(z.string()).optional(), // Zod schemas for path params
    query: z.record(z.string()).optional(),  // Zod schemas for query params
    body: z.string().optional(),             // Zod schema for request body
  }).optional(),
  
  cache: z.object({
    enabled: z.boolean().default(false),
    ttl: z.number().optional(),
    key: z.string().optional(), // Cache key template
    headers: z.array(z.string()).optional(), // Cache-Control headers
  }).optional(),
  
  rateLimit: z.object({
    max: z.number(),
    window: z.number(), // Time window in seconds
    keyGenerator: z.string().optional(), // Custom key generation logic
  }).optional(),
});

// Complete API configuration
export const ApiConfigSchema = z.object({
  version: z.string().default('1.0.0'),
  workflows: z.array(WorkflowSchema),
  endpoints: z.array(EndpointConfigSchema),
  
  // Global configuration
  global: z.object({
    defaultTimeout: z.number().default(30000),
    defaultCacheTtl: z.number().default(300),
    errorHandling: z.enum(['fail-fast', 'continue', 'retry']).default('fail-fast'),
    metrics: z.object({
      enabled: z.boolean().default(true),
      detailed: z.boolean().default(false),
    }).optional(),
  }).optional(),
});

// Type exports
export type NodeType = z.infer<typeof NodeTypeSchema>;
export type Connection = z.infer<typeof ConnectionSchema>;
export type BaseNode = z.infer<typeof BaseNodeSchema>;
export type DataSourceNode = z.infer<typeof DataSourceNodeSchema>;
export type TransformNode = z.infer<typeof TransformNodeSchema>;
export type AggregateNode = z.infer<typeof AggregateNodeSchema>;
export type FilterNode = z.infer<typeof FilterNodeSchema>;
export type CacheNode = z.infer<typeof CacheNodeSchema>;
export type MergeNode = z.infer<typeof MergeNodeSchema>;
export type SplitNode = z.infer<typeof SplitNodeSchema>;
export type ConditionalNode = z.infer<typeof ConditionalNodeSchema>;
export type Node = z.infer<typeof NodeSchema>;
export type Workflow = z.infer<typeof WorkflowSchema>;
export type EndpointConfig = z.infer<typeof EndpointConfigSchema>;
export type ApiConfig = z.infer<typeof ApiConfigSchema>;