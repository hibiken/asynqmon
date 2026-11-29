const environmentPrefix = () => `${window.ROOT_PATH}/environments/~`;

export function environmentPathSegment(): string | undefined {
  const pathname = window.location.pathname;
  const prefix = environmentPrefix();
  if (pathname.startsWith(prefix)) {
    return pathname.slice(prefix.length).split("/")[0];
  }
}

export function environmentHome(name: string): string {
  return `${environmentPrefix()}${encodeURIComponent(name)}/`;
}

export const paths = (matchEnvironment = false) => {
  const scoped = environmentPathSegment();
  let root = window.ROOT_PATH;
  if (scoped !== undefined) {
    root = matchEnvironment
      ? `${window.ROOT_PATH}/environments/:environment`
      : `${environmentPrefix()}${scoped}`;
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
