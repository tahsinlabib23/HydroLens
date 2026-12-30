import type { ComponentProps } from 'react';
import { useWorkspace } from '../../state/Workspace';
import { ChartTable } from '../common/ChartTable';

/** The numbers behind a drawing, in the language of the page. */
export function NumberTable(props: Omit<ComponentProps<typeof ChartTable>, 'lang'>) {
  const { lang } = useWorkspace();
  return <ChartTable lang={lang} {...props} />;
}
