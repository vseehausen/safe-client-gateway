import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter } from 'events';
import type {
  Workflow,
  Node,
  Connection,
  DataSourceNode,
  TransformNode,
  AggregateNode,
  FilterNode,
  CacheNode,
  MergeNode,
  SplitNode,
  ConditionalNode,
} from '../schemas/workflow.schema';
import { WorkflowExecutionContext } from './workflow-execution-context';
import { NodeExecutor } from './node-executor';
import { WorkflowMetrics } from './workflow-metrics';

export interface WorkflowExecutionResult {
  success: boolean;
  data?: any;
  error?: Error;
  metrics: {
    executionTime: number;
    nodesExecuted: number;
    cacheHits: number;
    cacheMisses: number;
  };
}

export interface ExecutionTrace {
  nodeId: string;
  startTime: number;
  endTime: number;
  success: boolean;
  error?: Error;
  cacheHit?: boolean;
}

@Injectable()
export class WorkflowEngine extends EventEmitter {
  private readonly logger = new Logger(WorkflowEngine.name);
  private readonly workflows = new Map<string, Workflow>();
  
  constructor(
    private readonly nodeExecutor: NodeExecutor,
    private readonly metrics: WorkflowMetrics,
  ) {
    super();
  }

  /**
   * Register a workflow for execution
   */
  registerWorkflow(workflow: Workflow): void {
    this.workflows.set(workflow.id, workflow);
    this.logger.log(`Registered workflow: ${workflow.id}`);
  }

  /**
   * Execute a workflow with given input data
   */
  async executeWorkflow(
    workflowId: string,
    inputData: any,
  ): Promise<WorkflowExecutionResult> {
    const startTime = Date.now();
    
    try {
      const workflow = this.workflows.get(workflowId);
      if (!workflow) {
        throw new Error(`Workflow not found: ${workflowId}`);
      }

      this.logger.debug(`Starting workflow execution: ${workflowId}`);
      this.emit('workflowStarted', { workflowId, inputData });

      // Create execution context
      const context = new WorkflowExecutionContext(workflow, inputData);
      
      // Build dependency graph
      const graph = this.buildDependencyGraph(workflow);
      
      // Execute nodes in topological order
      const executionTrace: ExecutionTrace[] = [];
      const result = await this.executeNodes(workflow, graph, context, executionTrace);

      const executionTime = Date.now() - startTime;
      const metrics = {
        executionTime,
        nodesExecuted: executionTrace.length,
        cacheHits: executionTrace.filter(t => t.cacheHit).length,
        cacheMisses: executionTrace.filter(t => !t.cacheHit).length,
      };

      this.metrics.recordExecution(workflowId, metrics);
      this.emit('workflowCompleted', { workflowId, result, metrics, trace: executionTrace });

      return {
        success: true,
        data: result,
        metrics,
      };

    } catch (error) {
      const executionTime = Date.now() - startTime;
      const metrics = {
        executionTime,
        nodesExecuted: 0,
        cacheHits: 0,
        cacheMisses: 0,
      };

      this.logger.error(`Workflow execution failed: ${workflowId}`, error);
      this.emit('workflowFailed', { workflowId, error, metrics });

      return {
        success: false,
        error: error as Error,
        metrics,
      };
    }
  }

  /**
   * Build dependency graph from workflow connections
   */
  private buildDependencyGraph(workflow: Workflow): Map<string, Set<string>> {
    const graph = new Map<string, Set<string>>();
    
    // Initialize all nodes
    workflow.nodes.forEach(node => {
      graph.set(node.id, new Set());
    });

    // Add dependencies from connections
    workflow.connections.forEach(conn => {
      const dependencies = graph.get(conn.to) || new Set();
      dependencies.add(conn.from);
      graph.set(conn.to, dependencies);
    });

    return graph;
  }

  /**
   * Execute nodes in dependency order
   */
  private async executeNodes(
    workflow: Workflow,
    graph: Map<string, Set<string>>,
    context: WorkflowExecutionContext,
    trace: ExecutionTrace[],
  ): Promise<any> {
    const executed = new Set<string>();
    const executing = new Set<string>();
    const results = new Map<string, any>();

    // Start with entry point
    const entryNode = workflow.nodes.find(n => n.id === workflow.entryPoint);
    if (!entryNode) {
      throw new Error(`Entry point not found: ${workflow.entryPoint}`);
    }

    // Execute nodes recursively with dependency resolution
    const executeNode = async (nodeId: string): Promise<any> => {
      if (executed.has(nodeId)) {
        return results.get(nodeId);
      }

      if (executing.has(nodeId)) {
        throw new Error(`Circular dependency detected involving node: ${nodeId}`);
      }

      executing.add(nodeId);
      const node = workflow.nodes.find(n => n.id === nodeId);
      if (!node) {
        throw new Error(`Node not found: ${nodeId}`);
      }

      // Wait for dependencies
      const dependencies = graph.get(nodeId) || new Set();
      const dependencyResults = new Map<string, any>();
      
      for (const depId of dependencies) {
        const depResult = await executeNode(depId);
        dependencyResults.set(depId, depResult);
      }

      // Prepare input data for this node
      let nodeInput = context.getInitialData();
      if (dependencies.size > 0) {
        // Merge dependency outputs based on connections
        const connections = workflow.connections.filter(c => c.to === nodeId);
        if (connections.length === 1) {
          nodeInput = dependencyResults.get(connections[0].from);
        } else if (connections.length > 1) {
          // Multiple inputs - merge them
          nodeInput = {};
          connections.forEach(conn => {
            const key = conn.port || conn.from;
            nodeInput[key] = dependencyResults.get(conn.from);
          });
        }
      }

      // Execute the node
      const nodeStartTime = Date.now();
      let nodeResult: any;
      let cacheHit = false;
      let nodeError: Error | undefined;

      try {
        const executionResult = await this.nodeExecutor.execute(node, nodeInput, context);
        nodeResult = executionResult.data;
        cacheHit = executionResult.cacheHit || false;
      } catch (error) {
        nodeError = error as Error;
        throw error;
      } finally {
        const nodeEndTime = Date.now();
        trace.push({
          nodeId,
          startTime: nodeStartTime,
          endTime: nodeEndTime,
          success: !nodeError,
          error: nodeError,
          cacheHit,
        });
      }

      results.set(nodeId, nodeResult);
      executed.add(nodeId);
      executing.delete(nodeId);

      return nodeResult;
    };

    // Execute all nodes starting from entry point
    await executeNode(workflow.entryPoint);

    // If there are multiple exit points, merge their results
    if (workflow.exitPoints.length === 1) {
      return results.get(workflow.exitPoints[0]);
    } else {
      const exitResults = {};
      workflow.exitPoints.forEach(exitId => {
        exitResults[exitId] = results.get(exitId);
      });
      return exitResults;
    }
  }

  /**
   * Get workflow execution metrics
   */
  getMetrics(workflowId?: string): any {
    return this.metrics.getMetrics(workflowId);
  }

  /**
   * List all registered workflows
   */
  listWorkflows(): string[] {
    return Array.from(this.workflows.keys());
  }

  /**
   * Get workflow definition
   */
  getWorkflow(workflowId: string): Workflow | undefined {
    return this.workflows.get(workflowId);
  }

  /**
   * Remove a workflow
   */
  removeWorkflow(workflowId: string): boolean {
    return this.workflows.delete(workflowId);
  }

  /**
   * Clear all workflows
   */
  clearWorkflows(): void {
    this.workflows.clear();
  }
}