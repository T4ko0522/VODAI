import type { SWRMutationResponse } from "swr/mutation";
import type { GetResponse, PostRequest, PostResponse } from "./schema";
import { nullish } from "@libts/nullish/dist";
import useSWR from "swr";
import useSWRMutation from "swr/mutation";
import { useToken } from "@/contexts/AuthContext";
import { getAuthorization } from "@/hooks/useAuthorization";
import { useFetcher } from "@/hooks/useFetcher";
import { useURL } from "@/hooks/useURL";

export function useUsers() {
  const { data, error, isLoading, mutate } = useSWR<GetResponse>(
    "api/v1/users",
    {
      revalidateIfStale: true,
      revalidateOnMount: true,
      revalidateOnReconnect: true,
    },
  );

  return {
    users: data ?? [],
    isLoading,
    isError: error,
    mutate,
  };
}

export function useAddUser() {
  const [token] = useToken();

  const url = useURL("/v1/users/", [token]);
  const { trigger, data, error, isMutating } = useSWRMutation(
    url,
    useFetcher("POST", getAuthorization(nullish(token))),
  ) satisfies SWRMutationResponse<PostResponse, Error, URL | null, PostRequest>;

  return {
    user: data ?? null,
    isLoading: isMutating,
    isError: error ?? null,
    addUser: trigger,
  };
}
