// import type {
//   PutRequest,
//   PutResponse,
//   GetResponse as UserResponse,
// } from "@/app/api/v1/users/[userId]/schema";
// import type {
//   PostRequest,
//   PostResponse,
//   GetResponse as UsersListResponse,
// } from "@/app/api/v1/users/schema";
// import type { RootState } from "@/store";
// import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

// type DeleteUserResponse = {
//   message: string
//   user: UserResponse
// };

// export const usersApi = createApi({
//   reducerPath: "usersApi",
//   baseQuery: fetchBaseQuery({
//     baseUrl: "/api",
//     prepareHeaders: (headers, { getState }) => {
//       const token = (getState() as RootState).auth.token;
//       if (token)
//         headers.set("Authorization", `Bearer ${token}`);
//       return headers;
//     },
//   }),
//   tagTypes: ["Users"],
//   endpoints: builder => ({
//     getUsers: builder.query<UsersListResponse, void>({
//       query: () => "v1/users",
//       providesTags: result =>
//         result
//           ? [
//               ...result.map(user => ({ type: "Users" as const, id: user.id })),
//               { type: "Users", id: "LIST" },
//             ]
//           : [{ type: "Users", id: "LIST" }],
//     }),
//     getUser: builder.query<UserResponse, number>({
//       query: userId => `v1/users/${userId}`,
//       providesTags: (_result, _error, userId) => [
//         { type: "Users", id: userId },
//       ],
//     }),
//     addUser: builder.mutation<PostResponse, PostRequest>({
//       query: body => ({
//         url: "v1/users",
//         method: "POST",
//         body,
//       }),
//       invalidatesTags: [{ type: "Users", id: "LIST" }],
//     }),
//     updateUser: builder.mutation<PutResponse, { userId: number, body: PutRequest }>({
//       query: ({ userId, body }) => ({
//         url: `v1/users/${userId}`,
//         method: "PUT",
//         body,
//       }),
//       invalidatesTags: (_result, _error, { userId }) => [
//         { type: "Users", id: userId },
//         { type: "Users", id: "LIST" },
//       ],
//     }),
//     deleteUser: builder.mutation<DeleteUserResponse, number>({
//       query: userId => ({
//         url: `v1/users/${userId}`,
//         method: "DELETE",
//       }),
//       invalidatesTags: (_result, _error, userId) => [
//         { type: "Users", id: userId },
//         { type: "Users", id: "LIST" },
//       ],
//     }),
//   }),
// });

// export const {
//   useGetUsersQuery,
//   useGetUserQuery,
//   useAddUserMutation,
//   useUpdateUserMutation,
//   useDeleteUserMutation,
// } = usersApi;
