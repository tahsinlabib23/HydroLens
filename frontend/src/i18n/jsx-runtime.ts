import * as react from 'react/jsx-runtime';
import { localiseProps } from './localise';

export const Fragment = react.Fragment;
export const jsx: typeof react.jsx = (type: any, props: any, key?: any) => react.jsx(type, localiseProps(type, props), key);
export const jsxs: typeof react.jsxs = (type: any, props: any, key?: any) => react.jsxs(type, localiseProps(type, props), key);
