import { Dispatch } from "redux";
import {
  listConnections,
  ListConnectionsResponse,
  RedisConnection,
} from "../api";
import { toErrorString } from "../utils";

export const LIST_CONNECTIONS_BEGIN = "LIST_CONNECTIONS_BEGIN";
export const LIST_CONNECTIONS_SUCCESS = "LIST_CONNECTIONS_SUCCESS";
export const LIST_CONNECTIONS_ERROR = "LIST_CONNECTIONS_ERROR";
export const SELECT_CONNECTION = "SELECT_CONNECTION";

interface ListConnectionsBeginAction {
  type: typeof LIST_CONNECTIONS_BEGIN;
}

interface ListConnectionsSuccessAction {
  type: typeof LIST_CONNECTIONS_SUCCESS;
  payload: ListConnectionsResponse;
}

interface ListConnectionsErrorAction {
  type: typeof LIST_CONNECTIONS_ERROR;
  error: string;
}

export function selectConnection(selected: RedisConnection | null) {
  return { type: SELECT_CONNECTION, selected } as const;
}

export type ConnectionsActionTypes =
  | ListConnectionsBeginAction
  | ListConnectionsSuccessAction
  | ListConnectionsErrorAction
  | ReturnType<typeof selectConnection>;

export function listConnectionsAsync() {
  return async (dispatch: Dispatch) => {
    dispatch({ type: LIST_CONNECTIONS_BEGIN });
    try {
      const payload = await listConnections();
      dispatch({ type: LIST_CONNECTIONS_SUCCESS, payload });
    } catch (error) {
      dispatch({
        type: LIST_CONNECTIONS_ERROR,
        error: toErrorString(error),
      });
    }
  };
}
