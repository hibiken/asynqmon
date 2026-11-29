import type { RedisSelection } from "./api";

const environmentPrefix = () => `${window.ROOT_PATH}/environments/`;

function encodeEnvironmentSegment(name: string): string {
  if (/^[A-Za-z0-9._~-]+$/.test(name)) {
    return name;
  }
  // Keep escapes out of the path so routers cannot reinterpret slashes,
  // dot segments or percent signs. The old encoder always escaped plus.
  const escaped = encodeURIComponent(name).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `+${escaped.replace(/%/g, "=")}`;
}

function decodeEnvironmentSegment(segment: string): string | null {
  if (!segment.startsWith("~")) {
    return null;
  }
  const value = segment.slice(1);
  try {
    if (!value.startsWith("+")) {
      return decodeURIComponent(value) || null;
    }
    const name = decodeURIComponent(value.slice(1).replace(/=/g, "%"));
    return name && encodeEnvironmentSegment(name) === value ? name : null;
  } catch {
    return null;
  }
}

export function connectionFromPath(): RedisSelection | null | undefined {
  const pathname = window.location.pathname;
  const prefix = environmentPrefix();
  if (!pathname.startsWith(prefix)) {
    return pathname === prefix.slice(0, -1) ? null : undefined;
  }
  const [segment, section, serviceSegment = ""] = pathname
    .slice(prefix.length)
    .split("/");
  const name = decodeEnvironmentSegment(segment);
  if (name === null) {
    return null;
  }
  if (section === "services") {
    const service = decodeEnvironmentSegment(serviceSegment);
    return service === null ? null : { environment: name, name: service };
  }
  return { name };
}

function connectionRoot({ name, environment }: RedisSelection): string {
  const segment = encodeEnvironmentSegment(name);
  if (environment === undefined) {
    return `${environmentPrefix()}~${segment}`;
  }
  return `${environmentPrefix()}~${encodeEnvironmentSegment(environment)}/services/~${segment}`;
}

export function connectionHome(selection: RedisSelection): string {
  return `${connectionRoot(selection)}/`;
}

export function scopeCurrentLocation(selection: RedisSelection): string {
  const relativePath = window.location.pathname
    .slice(window.ROOT_PATH.length)
    .replace(/^\//, "");
  return connectionHome(selection) + relativePath + window.location.search + window.location.hash;
}

export const paths = (matchEnvironment = false) => {
  const selection = connectionFromPath();
  let root = window.ROOT_PATH;
  if (selection === null) {
    root = `${environmentPrefix()}~`;
  } else if (selection !== undefined) {
    root = matchEnvironment
      ? `${window.ROOT_PATH}/environments/:environment${selection.environment === undefined ? "" : "/services/:service"}`
      : connectionRoot(selection);
  }
  return {
    HOME: `${root}/`,
    SETTINGS: `${root}/settings`,
    SERVERS: `${root}/servers`,
    SCHEDULERS: `${root}/schedulers`,
    QUEUE_DETAILS: `${root}/queues/:qname`,
    REDIS: `${root}/redis`,
    TASK_DETAILS: `${root}/queues/:qname/tasks/:taskId`,
    QUEUE_METRICS: `${root}/q/metrics`,
  };
};

/**************************************************************
                        Path Helper functions
 **************************************************************/

export function queueDetailsPath(qname: string, taskStatus?: string): string {
  const path = paths().QUEUE_DETAILS.replace(":qname", qname);
  if (taskStatus) {
    return `${path}?status=${taskStatus}`;
  }
  return path;
}

export function taskDetailsPath(qname: string, taskId: string): string {
  return paths()
    .TASK_DETAILS.replace(":qname", qname)
    .replace(":taskId", taskId);
}

/**************************************************************
                        URL Params
 **************************************************************/

export interface QueueDetailsRouteParams {
  qname: string;
}

export interface TaskDetailsRouteParams {
  qname: string;
  taskId: string;
}
