import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";
import type {
  PatchProjectRequest,
  PostProjectRequest,
  Project,
  ProjectOrder,
  ProjectResponse,
  ProjectsListResponse,
  ProjectsListStatus,
} from "@/app/api/v1/projects/schema";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

export type ProjectsListQuery = {
  status?: ProjectsListStatus
  q?: string
  limit?: number
  cursor?: string | null
  order?: ProjectOrder
};

type UpdateProjectRequest = {
  projectId: string
  body: PatchProjectRequest
};

type DeleteProjectResponse = {
  project: Project
};

export const projectsApi = createApi({
  reducerPath: "projectsApi",
  baseQuery: fetchBaseQuery({
    baseUrl: "/api/v1",
    credentials: "include",
  }),
  tagTypes: ["Projects"],
  keepUnusedDataFor: 300,
  refetchOnMountOrArgChange: true,
  refetchOnFocus: true,
  endpoints: builder => ({
    getProjects: builder.query<ProjectsListResponse, ProjectsListQuery>({
      query: (params) => {
        const searchParams = new URLSearchParams();
        if (params.status)
          searchParams.set("status", params.status);
        if (params.q)
          searchParams.set("q", params.q);
        if (params.limit)
          searchParams.set("limit", String(params.limit));
        if (params.cursor)
          searchParams.set("cursor", params.cursor);
        if (params.order)
          searchParams.set("order", params.order);
        const query = searchParams.toString();
        return query ? `projects?${query}` : "projects";
      },
      providesTags: result =>
        result
          ? [
              ...result.items.map(project => ({ type: "Projects" as const, id: project.id })),
              { type: "Projects", id: "LIST" },
            ]
          : [{ type: "Projects", id: "LIST" }],
    }),
    getProject: builder.query<ProjectResponse, string>({
      query: projectId => `projects/${projectId}`,
      providesTags: (_result, _error, projectId) => [{ type: "Projects", id: projectId }],
    }),
    createProject: builder.mutation<ProjectResponse, PostProjectRequest>({
      query: body => ({
        url: "projects",
        method: "POST",
        body,
      }),
      invalidatesTags: [{ type: "Projects", id: "LIST" }],
    }),
    updateProject: builder.mutation<ProjectResponse, UpdateProjectRequest>({
      query: ({ projectId, body }) => ({
        url: `projects/${projectId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_result, _error, { projectId }) => [
        { type: "Projects", id: projectId },
        { type: "Projects", id: "LIST" },
      ],
    }),
    deleteProject: builder.mutation<DeleteProjectResponse, string>({
      query: projectId => ({
        url: `projects/${projectId}`,
        method: "DELETE",
      }),
      invalidatesTags: (_result, _error, projectId) => [
        { type: "Projects", id: projectId },
        { type: "Projects", id: "LIST" },
      ],
    }),
    uploadThumbnail: builder.mutation<ProjectResponse, { projectId: string, file: File }>({
      query: ({ projectId, file }) => {
        const formData = new FormData();
        formData.append("thumbnail", file);
        return {
          url: `projects/${projectId}/thumbnail`,
          method: "POST",
          body: formData,
        };
      },
      invalidatesTags: (_result, _error, { projectId }) => [
        { type: "Projects", id: projectId },
        { type: "Projects", id: "LIST" },
      ],
    }),
    deleteThumbnail: builder.mutation<ProjectResponse, string>({
      query: projectId => ({
        url: `projects/${projectId}/thumbnail`,
        method: "DELETE",
      }),
      invalidatesTags: (_result, _error, projectId) => [
        { type: "Projects", id: projectId },
        { type: "Projects", id: "LIST" },
      ],
    }),
  }),
});

export function getFetchErrorMessage(error: unknown, fallback: string) {
  if (!error || typeof error !== "object") {
    return fallback;
  }
  const fetchError = error as FetchBaseQueryError & { data?: { message?: string } };
  if (fetchError?.data?.message) {
    return fetchError.data.message;
  }
  return fallback;
}

export const {
  useGetProjectsQuery,
  useGetProjectQuery,
  useCreateProjectMutation,
  useUpdateProjectMutation,
  useDeleteProjectMutation,
  useUploadThumbnailMutation,
  useDeleteThumbnailMutation,
} = projectsApi;
