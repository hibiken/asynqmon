import { AnyAction, combineReducers, configureStore, Dispatch, Middleware } from "@reduxjs/toolkit";
import { SELECT_CONNECTION, selectConnection } from "./actions/connectionsActions";
import { PREFETCH_QUEUES_SUCCESS } from "./actions/queuesActions";
import { connectionKey, Queue } from "./api";
import settingsReducer from "./reducers/settingsReducer";
import queuesReducer, { restoreQueues } from "./reducers/queuesReducer";
import tasksReducer from "./reducers/tasksReducer";
import groupsReducer from "./reducers/groupsReducer";
import serversReducer from "./reducers/serversReducer";
import schedulerEntriesReducer from "./reducers/schedulerEntriesReducer";
import snackbarReducer from "./reducers/snackbarReducer";
import queueStatsReducer from "./reducers/queueStatsReducer";
import redisInfoReducer from "./reducers/redisInfoReducer";
import metricsReducer from "./reducers/metricsReducer";
import connectionsReducer from "./reducers/connectionsReducer";
import { loadState } from "./localStorage";

function queueCacheReducer(state: Record<string, Queue[]> = {}, action: AnyAction) {
  if (action.type === PREFETCH_QUEUES_SUCCESS) {
    return { ...state, [action.key]: action.payload.queues };
  }
  return state;
}

const appReducer = combineReducers({
  settings: settingsReducer,
  queues: queuesReducer,
  tasks: tasksReducer,
  groups: groupsReducer,
  servers: serversReducer,
  schedulerEntries: schedulerEntriesReducer,
  snackbar: snackbarReducer,
  queueStats: queueStatsReducer,
  redis: redisInfoReducer,
  metrics: metricsReducer,
  connections: connectionsReducer,
  queueCache: queueCacheReducer,
});

export type AppState = ReturnType<typeof appReducer>;

function rootReducer(state: AppState | undefined, action: AnyAction): AppState {
  if (!state || action.type !== SELECT_CONNECTION || action.selected === state.connections.selected) {
    return appReducer(state, action);
  }

  let queueCache = state.queueCache;
  const previous = state.connections.selected;
  if (previous && state.queues.hasData) {
    queueCache = {
      ...queueCache,
      [connectionKey(previous)]: state.queues.data.map((q) => q.currentStats),
    };
  }

  const cached = action.selected && queueCache[connectionKey(action.selected)];
  const reset = appReducer(undefined, action);
  return {
    ...reset,
    settings: state.settings,
    connections: connectionsReducer(state.connections, action as ReturnType<typeof selectConnection>),
    queueCache,
    queues: cached ? restoreQueues(cached) : reset.queues,
  };
}

const scopeRequests: Middleware<{}, AppState> = ({ dispatch, getState }) => (next) => (action) => {
  if (typeof action !== "function" || !getState().connections.selected) {
    return next(action);
  }

  // Um retorno à mesma conexão já é outra visita, sem os resultados assíncronos da anterior.
  const { visit } = getState().connections;
  const scopedDispatch: Dispatch = (result) =>
    getState().connections.visit === visit ? dispatch(result) : result;
  return action(scopedDispatch, getState);
};

const preloadedState = loadState();

const store = configureStore({
  reducer: rootReducer,
  preloadedState,
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().prepend(scopeRequests),
});

export default store;
