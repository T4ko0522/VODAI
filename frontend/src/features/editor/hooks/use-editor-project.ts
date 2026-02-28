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

export function useEditorProjectId() {
  const params = useParams();
  return typeof params?.projectId === "string" ? params.projectId : undefined;
}

export function useEditorProjectTitle(options?: Pick<UseEditorProjectOptions, "fallbackTitle">) {
  const projectId = useEditorProjectId();
  const fallbackTitle = options?.fallbackTitle ?? DEFAULT_PROJECT_TITLE;
  const { title } = useGetProjectQuery(projectId ?? skipToken, {
    selectFromResult: ({ data }) => ({
      title: data?.project?.title ?? fallbackTitle,
    }),
  });

  return title;
}

export function useRenameEditorProject(options?: Pick<UseEditorProjectOptions, "maxTitleLength">) {
  const projectId = useEditorProjectId();
  const [updateProject] = useUpdateProjectMutation();
  const maxTitleLength = options?.maxTitleLength ?? EDITOR_PROJECT_TITLE_MAX_LENGTH;

  const renameProject = useCallback(
    (nextTitle: string, currentTitle?: string) => {
      if (!projectId) {
        return;
      }
      const trimmed = nextTitle.trim().slice(0, maxTitleLength);
      if (!trimmed || (typeof currentTitle === "string" && trimmed === currentTitle)) {
        return;
      }
      updateProject({ projectId, body: { title: trimmed } });
    },
    [projectId, maxTitleLength, updateProject],
  );

  return renameProject;
}
