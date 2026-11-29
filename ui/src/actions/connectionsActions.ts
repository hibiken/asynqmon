import { Dispatch } from "redux";
import {
  listConnections,
  RedisConnection,
  setSelectedConnection,
} from "../api";
import { connectionFromPath, scopeCurrentLocation } from "../paths";
import { toErrorString } from "../utils";

export const LIST_CONNECTIONS_BEGIN = "LIST_CONNECTIONS_BEGIN";
export const LIST_CONNECTIONS_SUCCESS = "LIST_CONNECTIONS_SUCCESS";
export const LIST_CONNECTIONS_ERROR = "LIST_CONNECTIONS_ERROR";

interface ListConnectionsBeginAction {
  type: typeof LIST_CONNECTIONS_BEGIN;
}

interface ListConnectionsSuccessAction {
  type: typeof LIST_CONNECTIONS_SUCCESS;
  connections: RedisConnection[];
  selected: RedisConnection | null;
  error: string;
}

interface ListConnectionsErrorAction {
  type: typeof LIST_CONNECTIONS_ERROR;
  error: string;
}

export type ConnectionsActionTypes =
  | ListConnectionsBeginAction
  | ListConnectionsSuccessAction
  | ListConnectionsErrorAction;

export function listConnectionsAsync() {
  return async (dispatch: Dispatch) => {
    dispatch({ type: LIST_CONNECTIONS_BEGIN });
    try {
      const resp = await listConnections();
      const requested = connectionFromPath();
      const destination = requested === undefined
        ? resp.default_selection || (resp.default ? { name: resp.default } : null)
        : requested;
      const selected = destination && resp.connections.find(({ name, environment }) =>
        name === destination.name && environment === destination.environment
      );
      if (selected) {
        if (requested === undefined && selected.environment !== undefined) {
          window.location.replace(scopeCurrentLocation(selected));
          return;
        }
        setSelectedConnection(selected);
      }
      dispatch({
        type: LIST_CONNECTIONS_SUCCESS,
        connections: resp.connections,
        selected: selected || null,
        error: selected ? "" : "This Redis environment or service is unavailable.",
      });
    } catch (error) {
      dispatch({
        type: LIST_CONNECTIONS_ERROR,
        error: toErrorString(error),
      });
    }
  };
}
