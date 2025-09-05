import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { WorkflowEngine } from '../engine/workflow-engine';
import { WorkflowConfigService } from './workflow-config.service';

@Injectable()
export class WorkflowRegistrationService implements OnModuleInit {
  private readonly logger = new Logger(WorkflowRegistrationService.name);

  constructor(
    private readonly workflowEngine: WorkflowEngine,
    private readonly configService: WorkflowConfigService,
  ) {}

  async onModuleInit() {
    await this.registerAllWorkflows();
  }

  /**
   * Register all workflows with the engine
   */
  private async registerAllWorkflows(): Promise<void> {
    const workflows = this.configService.getAllWorkflows();
    
    let registered = 0;
    let failed = 0;

    for (const workflow of workflows) {
      try {
        // Validate workflow before registration
        this.validateWorkflowIntegrity(workflow);
        
        // Register with engine
        this.workflowEngine.registerWorkflow(workflow);
        registered++;
        
        this.logger.debug(`Registered workflow: ${workflow.id}`);
      } catch (error) {
        failed++;
        this.logger.error(`Failed to register workflow ${workflow.id}`, error);
      }
    }

    this.logger.log(`Workflow registration complete: ${registered} registered, ${failed} failed`);
  }

  /**
   * Validate workflow integrity (nodes, connections, etc.)
   */
  private validateWorkflowIntegrity(workflow: any): void {
    // Check that entry point exists
    const entryNode = workflow.nodes.find((n: any) => n.id === workflow.entryPoint);
    if (!entryNode) {
      throw new Error(`Entry point node not found: ${workflow.entryPoint}`);
    }

    // Check that all exit points exist
    for (const exitPoint of workflow.exitPoints) {
      const exitNode = workflow.nodes.find((n: any) => n.id === exitPoint);
      if (!exitNode) {
        throw new Error(`Exit point node not found: ${exitPoint}`);
      }
    }

    // Check that all connections reference valid nodes
    const nodeIds = new Set(workflow.nodes.map((n: any) => n.id));
    
    for (const connection of workflow.connections) {
      if (!nodeIds.has(connection.from)) {
        throw new Error(`Connection references unknown source node: ${connection.from}`);
      }
      if (!nodeIds.has(connection.to)) {
        throw new Error(`Connection references unknown target node: ${connection.to}`);
      }
    }

    // Check for circular dependencies (basic check)
    this.checkForCircularDependencies(workflow);

    // Validate individual node configurations
    for (const node of workflow.nodes) {
      this.validateNodeConfiguration(node);
    }
  }

  /**
   * Basic circular dependency check
   */
  private checkForCircularDependencies(workflow: any): void {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    
    const buildAdjacencyList = () => {
      const graph = new Map<string, string[]>();
      
      workflow.nodes.forEach((node: any) => {
        graph.set(node.id, []);
      });
      
      workflow.connections.forEach((conn: any) => {
        const dependencies = graph.get(conn.to) || [];
        dependencies.push(conn.from);
        graph.set(conn.to, dependencies);
      });
      
      return graph;
    };

    const graph = buildAdjacencyList();
    
    const hasCycle = (nodeId: string): boolean => {
      if (recursionStack.has(nodeId)) {
        return true; // Back edge found - cycle detected
      }
      
      if (visited.has(nodeId)) {
        return false; // Already processed
      }
      
      visited.add(nodeId);
      recursionStack.add(nodeId);
      
      const dependencies = graph.get(nodeId) || [];
      for (const dep of dependencies) {
        if (hasCycle(dep)) {
          return true;
        }
      }
      
      recursionStack.delete(nodeId);
      return false;
    };

    for (const node of workflow.nodes) {
      if (hasCycle(node.id)) {
        throw new Error(`Circular dependency detected involving node: ${node.id}`);
      }
    }
  }

  /**
   * Validate individual node configuration
   */
  private validateNodeConfiguration(node: any): void {
    // Basic validation - node type specific validation is done in executors
    if (!node.id) {
      throw new Error('Node missing required id field');
    }
    
    if (!node.type) {
      throw new Error(`Node ${node.id} missing required type field`);
    }

    if (!node.config) {
      throw new Error(`Node ${node.id} missing required config field`);
    }

    // Type-specific validation
    switch (node.type) {
      case 'datasource':
        if (!node.config.provider) {
          throw new Error(`DataSource node ${node.id} missing provider`);
        }
        if (!node.config.endpoint) {
          throw new Error(`DataSource node ${node.id} missing endpoint`);
        }
        break;
      
      case 'transform':
        if (!node.config.operations || node.config.operations.length === 0) {
          throw new Error(`Transform node ${node.id} has no operations`);
        }
        break;
      
      case 'filter':
        if (!node.config.conditions || node.config.conditions.length === 0) {
          throw new Error(`Filter node ${node.id} has no conditions`);
        }
        break;
      
      case 'cache':
        if (!node.config.key) {
          throw new Error(`Cache node ${node.id} missing cache key`);
        }
        if (!node.config.ttl || node.config.ttl <= 0) {
          throw new Error(`Cache node ${node.id} missing or invalid TTL`);
        }
        break;
      
      case 'conditional':
        if (!node.config.condition) {
          throw new Error(`Conditional node ${node.id} missing condition`);
        }
        if (!node.config.then) {
          throw new Error(`Conditional node ${node.id} missing then reference`);
        }
        break;
    }
  }

  /**
   * Re-register all workflows (useful after config reload)
   */
  async reregisterWorkflows(): Promise<void> {
    // Clear existing workflows from engine
    this.workflowEngine.clearWorkflows();
    
    // Register all workflows again
    await this.registerAllWorkflows();
  }

  /**
   * Register a single workflow
   */
  async registerWorkflow(workflowId: string): Promise<void> {
    const workflow = this.configService.getWorkflow(workflowId);
    
    if (!workflow) {
      throw new Error(`Workflow not found in configuration: ${workflowId}`);
    }

    try {
      this.validateWorkflowIntegrity(workflow);
      this.workflowEngine.registerWorkflow(workflow);
      
      this.logger.log(`Successfully registered workflow: ${workflowId}`);
    } catch (error) {
      this.logger.error(`Failed to register workflow ${workflowId}`, error);
      throw error;
    }
  }

  /**
   * Get registration status
   */
  getRegistrationStatus(): {
    totalConfigured: number;
    totalRegistered: number;
    failed: string[];
  } {
    const configuredWorkflows = this.configService.getAllWorkflows();
    const registeredWorkflows = this.workflowEngine.listWorkflows();
    
    const configuredIds = new Set(configuredWorkflows.map(w => w.id));
    const registeredIds = new Set(registeredWorkflows);
    
    const failed = configuredWorkflows
      .filter(w => !registeredIds.has(w.id))
      .map(w => w.id);

    return {
      totalConfigured: configuredWorkflows.length,
      totalRegistered: registeredWorkflows.length,
      failed,
    };
  }
}