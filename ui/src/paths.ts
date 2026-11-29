const environmentPrefix = () => `${window.ROOT_PATH}/environments/~`;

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

export function environmentNameFromPath(): string | null | undefined {
  const pathname = window.location.pathname;
  const prefix = environmentPrefix();
  if (!pathname.startsWith(prefix)) {
    return undefined;
  }
  const segment = pathname.slice(prefix.length).split("/")[0];
  try {
    if (!segment.startsWith("+")) {
      return decodeURIComponent(segment) || null;
    }
    const name = decodeURIComponent(segment.slice(1).replace(/=/g, "%"));
    return name && encodeEnvironmentSegment(name) === segment ? name : null;
  } catch {
    return null;
  }
}

export function environmentHome(name: string): string {
  return `${environmentPrefix()}${encodeEnvironmentSegment(name)}/`;
}

export const paths = (matchEnvironment = false) => {
  const name = environmentNameFromPath();
  let root = window.ROOT_PATH;
  if (name !== undefined) {
    root = matchEnvironment
      ? `${window.ROOT_PATH}/environments/:environment`
      : `${environmentPrefix()}${name === null ? "" : encodeEnvironmentSegment(name)}`;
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
