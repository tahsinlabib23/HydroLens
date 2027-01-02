import { X } from 'lucide-react';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import { say } from '../../../i18n/localise';
import { Sheet } from '../../ui/Sheet';
import { LayerList, type LayerListProps } from './LayerList';

/** All layers: a panel at the right edge, or a sheet from below on phones. */
export function LayersPanel({ phone, onClose, ...list }: LayerListProps & { phone: boolean; onClose: () => void }) {
  const title = say('Show on the map', 'মানচিত্রে দেখান');
  if (phone)
    return (
      <Sheet title={title} size="medium" onClose={onClose}>
        <LayerList {...list} onShown={onClose} />
      </Sheet>
    );
  return <Panel title={title} onClose={onClose} list={list} />;
}

function Panel({ title, onClose, list }: { title: string; onClose: () => void; list: LayerListProps }) {
  const box = useDialogFocus<HTMLElement>(true, onClose, false);
  return (
    <aside ref={box} id="all-layers" aria-label={title} className="glass sheet-in flex min-h-0 flex-col overflow-hidden rounded-[20px] !bg-[rgba(6,20,23,0.86)]">
      <header className="flex items-center justify-between pb-2 pl-5 pr-2.5 pt-3">
        <h2 className="text-lg font-extrabold tracking-[-0.01em] text-foam">{title}</h2>
        <button type="button" onClick={onClose} aria-label={say('Close', 'বন্ধ করুন')} className="btn-icon !h-10 !w-10">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
        <LayerList {...list} />
      </div>
    </aside>
  );
}
