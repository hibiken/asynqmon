import { Dispatch } from "redux";
import {
  connectionKey,
  deleteQueue,
  listQueues,
  ListQueuesResponse,
  pauseQueue,
  RedisConnection,
  resumeQueue,
} from "../api";
import type { AppState } from "../store";
import { toErrorString, toErrorStringWithHttpStatus } from "../utils";

// List of queue related action types.
export const LIST_QUEUES_BEGIN = "LIST_QUEUES_BEGIN";
export const LIST_QUEUES_SUCCESS = "LIST_QUEUES_SUCCESS";
export const LIST_QUEUES_ERROR = "LIST_QUEUES_ERROR";
export const PREFETCH_QUEUES_SUCCESS = "PREFETCH_QUEUES_SUCCESS";
export const DELETE_QUEUE_BEGIN = "DELETE_QUEUE_BEGIN";
export const DELETE_QUEUE_SUCCESS = "DELETE_QUEUE_SUCCESS";
export const DELETE_QUEUE_ERROR = "DELETE_QUEUE_ERROR";
export const PAUSE_QUEUE_BEGIN = "PAUSE_QUEUE_BEGIN";
export const PAUSE_QUEUE_SUCCESS = "PAUSE_QUEUE_SUCCESS";
export const PAUSE_QUEUE_ERROR = "PAUSE_QUEUE_ERROR";
export const RESUME_QUEUE_BEGIN = "RESUME_QUEUE_BEGIN";
export const RESUME_QUEUE_SUCCESS = "RESUME_QUEUE_SUCCESS";
export const RESUME_QUEUE_ERROR = "RESUME_QUEUE_ERROR";

interface ListQueuesBeginAction {
  type: typeof LIST_QUEUES_BEGIN;
}

interface ListQueuesSuccessAction {
  type: typeof LIST_QUEUES_SUCCESS;
  payload: ListQueuesResponse;
}

interface ListQueuesErrorAction {
  type: typeof LIST_QUEUES_ERROR;
  error: string;
}

interface DeleteQueueBeginAction {
  type: typeof DELETE_QUEUE_BEGIN;
  queue: string; // name of the queue
}

interface DeleteQueueSuccessAction {
  type: typeof DELETE_QUEUE_SUCCESS;
  queue: string; // name of the queue
}

interface DeleteQueueErrorAction {
  type: typeof DELETE_QUEUE_ERROR;
  queue: string; // name of the queue
  error: string; // error description
}

interface PauseQueueBeginAction {
  type: typeof PAUSE_QUEUE_BEGIN;
  queue: string; // name of the queue
}

interface PauseQueueSuccessAction {
  type: typeof PAUSE_QUEUE_SUCCESS;
  queue: string; // name of the queue
}

interface PauseQueueErrorAction {
  type: typeof PAUSE_QUEUE_ERROR;
  queue: string; // name of the queue
  error: string; // error description
}

interface ResumeQueueBeginAction {
  type: typeof RESUME_QUEUE_BEGIN;
  queue: string; // name of the queue
}

interface ResumeQueueSuccessAction {
  type: typeof RESUME_QUEUE_SUCCESS;
  queue: string; // name of the queue
}

interface ResumeQueueErrorAction {
  type: typeof RESUME_QUEUE_ERROR;
  queue: string; // name of the queue
  error: string; // error description
}

// Union of all queues related action types.
export type QueuesActionTypes =
  | ListQueuesBeginAction
  | ListQueuesSuccessAction
  | ListQueuesErrorAction
  | DeleteQueueBeginAction
  | DeleteQueueSuccessAction
  | DeleteQueueErrorAction
  | PauseQueueBeginAction
  | PauseQueueSuccessAction
  | PauseQueueErrorAction
  | ResumeQueueBeginAction
  | ResumeQueueSuccessAction
  | ResumeQueueErrorAction;

const inFlight = new Map<string, Promise<ListQueuesResponse>>();

function fetchQueues(connection: RedisConnection) {
  const key = connectionKey(connection);
  const pending = inFlight.get(key);
  if (pending) {
    return pending;
  }
  const request = listQueues(connection).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

export function listQueuesAsync() {
  return async (dispatch: Dispatch, getState: () => AppState) => {
    const { connections: { selected, recent, visit }, queues } = getState();
    if (!selected || queues.loading) {
      return;
    }

    dispatch({ type: LIST_QUEUES_BEGIN });
    try {
      const payload = await fetchQueues(selected);
      if (getState().connections.visit !== visit) {
        return;
      }
      dispatch({ type: LIST_QUEUES_SUCCESS, payload });
    } catch (error) {
      if (getState().connections.visit === visit) {
        console.error(`listQueuesAsync: ${toErrorStringWithHttpStatus(error)}`);
        dispatch({ type: LIST_QUEUES_ERROR, error: toErrorString(error) });
      }
      return;
    }

    const alternative = recent[1];
    if (!queues.fresh && alternative && getState().connections.visit === visit) {
      try {
        const payload = await fetchQueues(alternative);
        dispatch({
          type: PREFETCH_QUEUES_SUCCESS,
          key: connectionKey(alternative),
          payload,
        });
      } catch {
        // A falha da alternativa não altera a tabela nem o estado da seleção ativa.
      }
    }
  };
}

export function deleteQueueAsync(qname: string) {
  return async (dispatch: Dispatch<QueuesActionTypes>) => {
    dispatch({
      type: DELETE_QUEUE_BEGIN,
      queue: qname,
    });
    try {
      await deleteQueue(qname);
      // FIXME: this action doesn't get dispatched when server stalls
      dispatch({
        type: DELETE_QUEUE_SUCCESS,
        queue: qname,
      });
    } catch (error) {
      console.error(error);
      dispatch({
        type: DELETE_QUEUE_ERROR,
        queue: qname,
        error: toErrorString(error),
      });
    }
  };
}

export function pauseQueueAsync(qname: string) {
  return async (dispatch: Dispatch<QueuesActionTypes>) => {
    dispatch({ type: PAUSE_QUEUE_BEGIN, queue: qname });
    try {
      await pauseQueue(qname);
      dispatch({ type: PAUSE_QUEUE_SUCCESS, queue: qname });
    } catch (error) {
      console.error("pauseQueueAsynq: ", toErrorStringWithHttpStatus(error));
      dispatch({
        type: PAUSE_QUEUE_ERROR,
        queue: qname,
        error: toErrorString(error),
      });
    }
  };
}

export function resumeQueueAsync(qname: string) {
  return async (dispatch: Dispatch<QueuesActionTypes>) => {
    dispatch({ type: RESUME_QUEUE_BEGIN, queue: qname });
    try {
      await resumeQueue(qname);
      dispatch({ type: RESUME_QUEUE_SUCCESS, queue: qname });
    } catch (error) {
      console.error("resumeQueueAsync: ", toErrorStringWithHttpStatus(error));
      dispatch({
        type: RESUME_QUEUE_ERROR,
        queue: qname,
        error: toErrorString(error),
      });
    }
  };
}
