import { WorkflowDefinition, WorkflowNotFoundError } from "../common/mod.ts";
import { validateWorkflowId } from "../common/mod.ts";
import { ValidationError } from "../common/mod.ts";
import { join } from "@std/path";
import { ensureDir } from "../common/mod.ts";

export class WorkflowRegistry {
  private workflows: Map<string, WorkflowDefinition> = new Map();
  private storageDir: string;

  constructor(storageDir: string) {
    this.storageDir = storageDir;
    Deno.mkdirSync(storageDir, { recursive: true });
  }

  async register(workflow: WorkflowDefinition): Promise<WorkflowDefinition> {
    if (!validateWorkflowId(workflow.id)) {
      throw new ValidationError(
        `Invalid workflow ID: ${workflow.id}. Must match ^[a-zA-Z0-9_-]{1,128}$`,
      );
    }

    this.validateWorkflow(workflow);

    const storedPath = join(this.storageDir, `${workflow.id}.json`);
    await Deno.writeTextFile(storedPath, JSON.stringify(workflow, null, 2));

    this.workflows.set(workflow.id, workflow);
    return workflow;
  }

  async unregister(workflowId: string): Promise<void> {
    if (!this.workflows.has(workflowId)) {
      throw new WorkflowNotFoundError(workflowId);
    }

    try {
      const storedPath = join(this.storageDir, `${workflowId}.json`);
      await Deno.remove(storedPath);
    } catch (error) {
      console.warn(`Failed to delete workflow file for ${workflowId}:`, error);
    }

    this.workflows.delete(workflowId);
  }

  get(workflowId: string): WorkflowDefinition {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }
    return workflow;
  }

  has(workflowId: string): boolean {
    return this.workflows.has(workflowId);
  }

  list(): WorkflowDefinition[] {
    return Array.from(this.workflows.values());
  }

  private validateWorkflow(workflow: WorkflowDefinition): void {
    if (!workflow.name || workflow.name.trim().length === 0) {
      throw new ValidationError("Workflow name is required");
    }

    if (!workflow.steps || workflow.steps.length === 0) {
      throw new ValidationError("Workflow must have at least one step");
    }

    const stepIds = new Set<string>();
    for (const step of workflow.steps) {
      if (!step.id || step.id.trim().length === 0) {
        throw new ValidationError("Each step must have an ID");
      }

      if (stepIds.has(step.id)) {
        throw new ValidationError(`Duplicate step ID: ${step.id}`);
      }
      stepIds.add(step.id);

      if (!step.functionId || step.functionId.trim().length === 0) {
        throw new ValidationError(`Step ${step.id} must have a functionId`);
      }

      if (step.retryConfig) {
        if (step.retryConfig.maxAttempts < 1) {
          throw new ValidationError(
            `Step ${step.id} retryConfig.maxAttempts must be >= 1`,
          );
        }
        if (step.retryConfig.backoffMs < 0) {
          throw new ValidationError(
            `Step ${step.id} retryConfig.backoffMs must be >= 0`,
          );
        }
        if (step.retryConfig.backoffMultiplier < 1) {
          throw new ValidationError(
            `Step ${step.id} retryConfig.backoffMultiplier must be >= 1`,
          );
        }
      }

      if (step.timeoutMs !== undefined && step.timeoutMs < 0) {
        throw new ValidationError(
          `Step ${step.id} timeoutMs must be >= 0`,
        );
      }
    }

    if (
      workflow.onFailure !== undefined &&
      !["rollback", "stop", "continue"].includes(workflow.onFailure)
    ) {
      throw new ValidationError(
        `Invalid onFailure value: ${workflow.onFailure}. Must be one of: rollback, stop, continue`,
      );
    }
  }

  async loadFromStorage(): Promise<void> {
    try {
      for await (const entry of Deno.readDir(this.storageDir)) {
        if (entry.isFile && entry.name.endsWith(".json")) {
          const workflowId = entry.name.slice(0, -5);
          const filePath = join(this.storageDir, entry.name);

          try {
            const content = await Deno.readTextFile(filePath);
            const workflow = JSON.parse(content) as WorkflowDefinition;
            this.workflows.set(workflowId, workflow);
          } catch (error) {
            console.warn(`Failed to load workflow ${workflowId}:`, error);
          }
        }
      }
    } catch (error) {
      console.warn(`Failed to scan workflow storage directory:`, error);
    }
  }

  clear(): void {
    this.workflows.clear();
  }
}
