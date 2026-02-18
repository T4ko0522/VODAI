import { skipToken } from "@reduxjs/toolkit/query";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { useGetProjectQuery, useUpdateProjectMutation } from "@/features/projects/projectsApi";

export const EDITOR_PROJECT_TITLE_MAX_LENGTH = 120;
const DEFAULT_PROJECT_TITLE = "Untitled Project";

type UseEditorProjectOptions = {
  fallbackTitle?: string
  maxTitleLength?: number
};

// Shared editor project access: resolves projectId, fetches project, and centralizes title updates.
export function useEditorProject(options?: UseEditorProjectOptions) {
  const params = useParams();
  const projectId = typeof params?.projectId === "string" ? params.projectId : undefined;
  const { data, isLoading, error } = useGetProjectQuery(projectId ?? skipToken);
  const [updateProject] = useUpdateProjectMutation();

  const title = data?.project?.title ?? options?.fallbackTitle ?? DEFAULT_PROJECT_TITLE;
  const maxTitleLength = options?.maxTitleLength ?? EDITOR_PROJECT_TITLE_MAX_LENGTH;

  const renameProject = useCallback(
    (nextTitle: string) => {
      if (!projectId) {
        return;
      }
      const trimmed = nextTitle.trim().slice(0, maxTitleLength);
      if (!trimmed || trimmed === (data?.project?.title ?? "")) {
        return;
      }
      updateProject({ projectId, body: { title: trimmed } });
    },
    [projectId, maxTitleLength, data?.project?.title, updateProject],
  );

  return {
    projectId,
    project: data?.project,
    title,
    isLoading,
    error,
    renameProject,
  };
}
