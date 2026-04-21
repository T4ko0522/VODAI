import { configureStore } from "@reduxjs/toolkit";
import authReducer from "@/features/auth/authSlice";
import { projectsApi } from "@/features/projects/projectsApi";
import projectsReducer from "@/features/projects/projectsSlice";

export const makeStore = () =>
  configureStore({
    reducer: {
      [projectsApi.reducerPath]: projectsApi.reducer,
      auth: authReducer,
      projects: projectsReducer,
    },
    middleware: getDefaultMiddleware =>
      getDefaultMiddleware({
        serializableCheck: false,
        immutableCheck: false,
      }).concat(projectsApi.middleware),
  });

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
