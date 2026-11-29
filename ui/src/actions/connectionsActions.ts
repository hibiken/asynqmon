import { Dispatch } from "redux";
import {
  listConnections,
  RedisConnection,
  setSelectedConnectionName,
} from "../api";
import { environmentPathSegment } from "../paths";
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
  selected: string;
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
      const segment = environmentPathSegment();
      const selected = resp.connections.find(({ name }) =>
        segment === undefined
          ? name === resp.default
          : encodeURIComponent(name) === segment
      );
      if (selected) {
        setSelectedConnectionName(selected.name);
      }
      dispatch({
        type: LIST_CONNECTIONS_SUCCESS,
        connections: resp.connections,
        selected: selected?.name || "",
        error: selected ? "" : "This Redis environment is unavailable.",
      });
    } catch (error) {
      dispatch({
        type: LIST_CONNECTIONS_ERROR,
        error: toErrorString(error),
      });
    }
  };
}
