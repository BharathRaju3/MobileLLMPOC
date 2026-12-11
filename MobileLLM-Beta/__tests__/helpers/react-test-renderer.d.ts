// The parts of react-test-renderer (it comes with jest-expo, without types) that screens.test.tsx uses.
declare module 'react-test-renderer' {
  import type { ReactElement } from 'react';

  export interface ReactTestInstance {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    props: Record<string, any>;
    findAll(predicate: (node: ReactTestInstance) => boolean): ReactTestInstance[];
  }
  export interface ReactTestRendererJSON {
    children: (ReactTestRendererJSON | string)[] | null;
  }
  export interface ReactTestRenderer {
    root: ReactTestInstance;
    toJSON(): ReactTestRendererJSON | ReactTestRendererJSON[] | null;
    unmount(): void;
  }
  export function create(element: ReactElement): ReactTestRenderer;
  export function act(callback: () => Promise<void>): Promise<void>;
}
