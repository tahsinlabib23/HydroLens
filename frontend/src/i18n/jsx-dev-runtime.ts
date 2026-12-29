import * as react from 'react/jsx-dev-runtime';
import { localiseProps } from './localise';

export const Fragment = react.Fragment;
export const jsxDEV = (type: any, props: any, ...rest: any[]) =>
  (react.jsxDEV as (...args: any[]) => any)(type, localiseProps(type, props), ...rest);
