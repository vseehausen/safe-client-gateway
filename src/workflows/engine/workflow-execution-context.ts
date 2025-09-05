import type { Workflow } from '../schemas/workflow.schema';

/**
 * Execution context for a workflow run
 * Holds state and data passed between nodes
 */
export class WorkflowExecutionContext {
  private readonly variables = new Map<string, any>();
  private readonly nodeResults = new Map<string, any>();
  private readonly startTime = Date.now();

  constructor(
    private readonly workflow: Workflow,
    private readonly initialData: any,
  ) {
    // Initialize with input data
    if (initialData) {
      this.variables.set('input', initialData);
    }
  }

  /**
   * Get the initial input data
   */
  getInitialData(): any {
    return this.initialData;
  }

  /**
   * Get workflow definition
   */
  getWorkflow(): Workflow {
    return this.workflow;
  }

  /**
   * Set a variable in the execution context
   */
  setVariable(key: string, value: any): void {
    this.variables.set(key, value);
  }

  /**
   * Get a variable from the execution context
   */
  getVariable(key: string): any {
    return this.variables.get(key);
  }

  /**
   * Check if a variable exists
   */
  hasVariable(key: string): boolean {
    return this.variables.has(key);
  }

  /**
   * Get all variables
   */
  getAllVariables(): Record<string, any> {
    return Object.fromEntries(this.variables.entries());
  }

  /**
   * Set the result of a node execution
   */
  setNodeResult(nodeId: string, result: any): void {
    this.nodeResults.set(nodeId, result);
  }

  /**
   * Get the result of a node execution
   */
  getNodeResult(nodeId: string): any {
    return this.nodeResults.get(nodeId);
  }

  /**
   * Get all node results
   */
  getAllNodeResults(): Record<string, any> {
    return Object.fromEntries(this.nodeResults.entries());
  }

  /**
   * Get execution time so far
   */
  getExecutionTime(): number {
    return Date.now() - this.startTime;
  }

  /**
   * Resolve template string with context variables
   * Supports ${variable} syntax
   */
  resolveTemplate(template: string): string {
    return template.replace(/\${(\w+(?:\.\w+)*)}/g, (match, path) => {
      const value = this.resolvePropertyPath(path);
      return value != null ? String(value) : match;
    });
  }

  /**
   * Resolve a property path like 'input.chainId' from context
   */
  resolvePropertyPath(path: string): any {
    const parts = path.split('.');
    let current: any;

    // Start with special context variables or regular variables
    if (parts[0] === 'input') {
      current = this.initialData;
      parts.shift();
    } else if (parts[0] === 'variables') {
      current = this.getAllVariables();
      parts.shift();
    } else if (parts[0] === 'results') {
      current = this.getAllNodeResults();
      parts.shift();
    } else {
      current = this.getVariable(parts[0]);
      parts.shift();
    }

    // Navigate nested properties
    for (const part of parts) {
      if (current == null) return undefined;
      current = current[part];
    }

    return current;
  }

  /**
   * Create a child context for sub-workflow execution
   */
  createChildContext(data: any): WorkflowExecutionContext {
    const child = new WorkflowExecutionContext(this.workflow, data);
    
    // Copy parent variables
    this.variables.forEach((value, key) => {
      child.setVariable(key, value);
    });

    return child;
  }

  /**
   * Merge results from a child context
   */
  mergeChildContext(child: WorkflowExecutionContext): void {
    child.getAllVariables().forEach((value, key) => {
      this.setVariable(key, value);
    });
  }
}