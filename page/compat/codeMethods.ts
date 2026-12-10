// applets/code/src/compat/codeMethods.ts
//
// The Code page's file helpers call the Applet's own methods
// (`@rightplace/code.<verb>`), never Core commands, so the same page works in
// RightPlace Core and in a browser tab. Each open Code folder binds the
// methods of the Resource that owns it; helpers find them by the folder path
// (`basePath`) they already receive, so two Code tabs never cross.

type Method = (params: unknown) => Promise<unknown>;

const bindings = new Map<string, { methods: Record<string, Method>; resourceId: string }>();

export function bindCodeMethods(folderPath: string, methods: unknown, resourceId: string): void {
  bindings.set(folderPath, { methods: methods as Record<string, Method>, resourceId });
}

export function callCode<T>(basePath: string, verb: string, params: Record<string, unknown>): Promise<T> {
  const binding = bindings.get(basePath);
  const method = binding?.methods[`@rightplace/code.${verb}`];
  if (!binding || !method) {
    return Promise.reject(new Error(`@rightplace/code.${verb} is unavailable for this folder`));
  }
  return method({ ...params, resourceId: binding.resourceId }) as Promise<T>;
}
