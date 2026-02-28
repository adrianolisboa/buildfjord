export type RepositorySummary = {
  id: string;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  url: string;
  updatedAt: string;
};

export type WorkflowStatusState =
  | "idle"
  | "running"
  | "success"
  | "failed"
  | "cancelled"
  | "neutral";

export type WorkflowSnapshot = {
  id: number | null;
  state: WorkflowStatusState;
  label: string;
  workflow: string | null;
  url: string | null;
  updatedAt: string | null;
  createdAt: string | null;
  branch: string | null;
  event: string | null;
  runNumber: number | null;
  isRunning: boolean;
};

export type RepoStatusSnapshot = {
  repo: string;
  status?: WorkflowSnapshot;
  latestCompleted?: WorkflowSnapshot;
  recentRuns?: WorkflowSnapshot[];
  error?: string;
};
