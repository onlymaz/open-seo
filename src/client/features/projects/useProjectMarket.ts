import { useQuery } from "@tanstack/react-query";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import type { ProjectMarket, ProjectSummary } from "./types";

/** The project's full row, or undefined until the projects query resolves. */
export function useProject(projectId: string): ProjectSummary | undefined {
  const projectsQuery = useQuery(projectsQueryOptions());

  return projectsQuery.data?.find((project) => project.id === projectId);
}

/** The project's default market, or undefined until the projects query resolves. */
export function useProjectMarket(projectId: string): ProjectMarket | undefined {
  return useProject(projectId);
}
