import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
  type AddonNote,
  NOTE_LIMITS,
  type NoteModule,
  isWebLink,
  noteKey,
} from '@/lib/addonManager/notes/note';
import { errorMessage } from '@/lib/utils/errors';
import { useAddonNoteSave, useAddonNotes } from '@/queries/useAddonManager';

/** The add-on a note is written for. */
export interface NoteTarget {
  module: NoteModule;
  folderName: string;
  /** The name the list shows. */
  label: string;
}

interface AddonNoteDialogProps {
  target: NoteTarget | null;
  onClose: () => void;
}

const LINK_PLACEHOLDER = 'https://';
const NO_NOTE: AddonNote = { note: '', link: '', version: '' };

function NoteForm({
  target,
  saved,
  onClose,
}: {
  target: NoteTarget;
  saved: AddonNote;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const save = useAddonNoteSave();
  const [note, setNote] = useState(saved.note);
  const [link, setLink] = useState(saved.link);
  const [version, setVersion] = useState(saved.version);
  const [error, setError] = useState<string | null>(null);
  const cleanLink = link.trim();
  const linkOk = cleanLink === '' || isWebLink(cleanLink);

  const handleSave = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        module: target.module,
        folderName: target.folderName,
        note: { note: note.trim(), link: cleanLink, version: version.trim() },
      });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="addon-note-text">{t('addonManager.notes.note')}</Label>
          <Textarea
            id="addon-note-text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={NOTE_LIMITS.note}
            rows={4}
            placeholder={t('addonManager.notes.notePlaceholder')}
            autoFocus
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="addon-note-link">{t('addonManager.notes.link')}</Label>
          <div className="flex items-center gap-2">
            <Input
              id="addon-note-link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              maxLength={NOTE_LIMITS.link}
              placeholder={LINK_PLACEHOLDER}
              className="min-w-0 flex-1 font-mono text-sm"
            />
            <Button
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={cleanLink === '' || !linkOk}
              onClick={() => window.appAPI.openExternal(cleanLink)}
              tooltip={t('addonManager.notes.openLink')}
              aria-label={t('addonManager.notes.openLink')}
            >
              <ExternalLink className="h-4 w-4" />
            </Button>
          </div>
          {!linkOk && (
            <p className="text-destructive text-xs">{t('addonManager.notes.linkInvalid')}</p>
          )}
        </div>
        {target.module === 'scenery' && (
          <div className="space-y-1.5">
            <Label htmlFor="addon-note-version">{t('addonManager.notes.version')}</Label>
            <Input
              id="addon-note-version"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              maxLength={NOTE_LIMITS.version}
              className="w-40 font-mono text-sm"
            />
          </div>
        )}
        {error && <p className="text-destructive text-sm">{error}</p>}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" onClick={handleSave} disabled={!linkOk || save.isPending}>
          {save.isPending ? <Spinner /> : t('common.save')}
        </Button>
      </div>
    </>
  );
}

/** The pilot's own note, link and installed version for one add-on. */
export function AddonNoteDialog({ target, onClose }: AddonNoteDialogProps) {
  const { t } = useTranslation();
  const { data: notes } = useAddonNotes();
  if (!target) return null;
  const key = noteKey(target.module, target.folderName);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('addonManager.notes.title')}</DialogTitle>
          <DialogDescription className="truncate font-mono" title={target.label}>
            {target.label}
          </DialogDescription>
        </DialogHeader>
        <NoteForm key={key} target={target} saved={notes?.[key] ?? NO_NOTE} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
