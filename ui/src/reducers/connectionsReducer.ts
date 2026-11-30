import {
  ConnectionsActionTypes,
  LIST_CONNECTIONS_BEGIN,
  LIST_CONNECTIONS_ERROR,
  LIST_CONNECTIONS_SUCCESS,
  SELECT_CONNECTION,
} from "../actions/connectionsActions";
import { RedisConnection, RedisSelection } from "../api";

export interface ConnectionsState {
  loading: boolean;
  error: string;
  connections: RedisConnection[];
  selected: RedisConnection | null;
  defaultSelection: RedisSelection | null;
  visit: number;
}

export const initialState: ConnectionsState = {
  loading: true,
  error: "",
  connections: [],
  selected: null,
  defaultSelection: null,
  visit: 0,
};

function connectionsReducer(
  state = initialState,
  action: ConnectionsActionTypes
): ConnectionsState {
  switch (action.type) {
    case LIST_CONNECTIONS_BEGIN:
      return { ...state, loading: true, error: "" };

    case LIST_CONNECTIONS_SUCCESS: {
      const { connections, default_selection, default: defaultName } = action.payload;
      return {
        ...state,
        loading: false,
        connections,
        defaultSelection: default_selection ?? (defaultName ? { name: defaultName } : null),
      };
    }

    case SELECT_CONNECTION: {
      const { selected } = action;
      if (selected === state.selected) {
        return state;
      }
      return {
        ...state,
        selected,
        visit: state.visit + 1,
      };
    }

    case LIST_CONNECTIONS_ERROR:
      return { ...state, loading: false, error: action.error };

    default:
      return state;
  }
}

export default connectionsReducer;
