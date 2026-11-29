import {
  ConnectionsActionTypes,
  LIST_CONNECTIONS_BEGIN,
  LIST_CONNECTIONS_ERROR,
  LIST_CONNECTIONS_SUCCESS,
} from "../actions/connectionsActions";
import { RedisConnection } from "../api";

export interface ConnectionsState {
  loading: boolean;
  error: string;
  connections: RedisConnection[];
  selected: RedisConnection | null;
}

export const initialState: ConnectionsState = {
  loading: true,
  error: "",
  connections: [],
  selected: null,
};

function connectionsReducer(
  state = initialState,
  action: ConnectionsActionTypes
): ConnectionsState {
  switch (action.type) {
    case LIST_CONNECTIONS_BEGIN:
      return { ...state, loading: true, error: "" };

    case LIST_CONNECTIONS_SUCCESS:
      return {
        loading: false,
        connections: action.connections,
        selected: action.selected,
        error: action.error,
      };

    case LIST_CONNECTIONS_ERROR:
      return { ...state, loading: false, error: action.error };

    default:
      return state;
  }
}

export default connectionsReducer;
