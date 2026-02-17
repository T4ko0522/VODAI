import { configureStore } from "@reduxjs/toolkit";
import authReducer from "@/features/auth/authSlice";
import { projectsApi } from "@/features/projects/projectsApi";
import projectsReducer from "@/features/projects/projectsSlice";
import uiReducer from "@/features/ui/uiSlice";
// import { usersApi } from "@/features/users/usersApi";

export const makeStore = () =>
  configureStore({
    reducer: {
      [projectsApi.reducerPath]: projectsApi.reducer,
      // [usersApi.reducerPath]: usersApi.reducer,
      auth: authReducer,
      projects: projectsReducer,
      ui: uiReducer,
    },
    middleware: getDefaultMiddleware =>
      // getDefaultMiddleware().concat(usersApi.middleware),
      getDefaultMiddleware().concat(projectsApi.middleware),
  });

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
