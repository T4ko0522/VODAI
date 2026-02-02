import type { SWRMutationResponse } from "swr/mutation";
import type { DeleteResponse, GetResponse, PutRequest, PutResponse } from "./schema";
import { nullish } from "@libts/nullish/dist";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import { useToken } from "@/contexts/AuthContext";
import { getAuthorization } from "@/hooks/useAuthorization";
import { useFetcher } from "@/hooks/useFetcher";
import { useURL } from "@/hooks/useURL";

export function useUser(userId: string | null) {
  const [token] = useToken();
  const { data, error, isLoading } = useSWR<GetResponse>(
    useURL(`/v1/users/${userId}`, [token]),
    useFetcher("GET", getAuthorization(token)),
    {
      revalidateIfStale: true,
      revalidateOnMount: true,
      revalidateOnReconnect: true,
    },
  );

  return {
    user: data,
    isLoading,
    isError: error,
    mutate: (data?: GetResponse) => mutate(`/users/${userId}`, data, false),
  };
}

export function useUpdateUser(userId: string | null) {
  const [token] = useToken();

  const url = useURL(`/v1/users/${userId}`, [token, userId]);
  const { trigger, data, error, isMutating } = useSWRMutation(
    url,
    useFetcher("PUT", getAuthorization(nullish(token))),
  ) satisfies SWRMutationResponse<PutResponse, Error, URL | null, PutRequest>;

  return {
    user: data ?? null,
    isLoading: isMutating,
    isError: error ?? null,
    addUser: trigger,
  };
}

export function useDeleteUser(userId: number | null) {
  // const [token] = useToken();
  const token = "";

  const url = useURL(`/v1/users/${userId}`, [token, userId]);
  const { trigger, data, error, isMutating } = useSWRMutation(
    url,
    useFetcher("DELETE", getAuthorization(nullish(token))),
  ) satisfies SWRMutationResponse<DeleteResponse, Error, URL | null>;

  return {
    user: data ?? null,
    isLoading: isMutating,
    isError: error ?? null,
    deleteUser: trigger,
  };
}
