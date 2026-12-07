/*
 * Copyright 2026 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { Progress } from '@backstage/core-components';
import Button from '@material-ui/core/Button';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogTitle from '@material-ui/core/DialogTitle';
import Step from '@material-ui/core/Step';
import StepLabel from '@material-ui/core/StepLabel';
import Stepper from '@material-ui/core/Stepper';
import Typography from '@material-ui/core/Typography';
import Alert from '@material-ui/lab/Alert';
import {
  mergeText,
  PageSource,
  resolveConflicts,
} from '@backstage-community/plugin-techdocs-cms-common';
import { techdocsCmsApiRef } from '../../api/TechDocsCmsClient';
import { useEditorSession } from '../../session/EditorSession';
import { FriendlyDiff } from '../Diff/FriendlyDiff';
import { ChoiceState, ConflictResolver } from './ConflictResolver';

/**
 * "Review and update": shows what changed in the published page since the
 * draft started, then folds those changes into the draft, asking the user
 * about each part both sides changed.
 */
export function ReviewAndUpdateDialog(props: {
  path: string;
  open: boolean;
  onClose(updated: boolean): void;
}) {
  const api = useApi(techdocsCmsApiRef);
  const session = useEditorSession();
  const { path, open } = props;
  const [published, setPublished] = useState<PageSource>();
  const [error, setError] = useState<Error>();
  const [step, setStep] = useState(0);
  const [choices, setChoices] = useState<ChoiceState[]>([]);
  const [draft, setDraft] = useState(session.drafts[path]);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setChoices([]);
    setPublished(undefined);
    setError(undefined);
    setDraft(session.drafts[path]);
    (async () => {
      const d = session.drafts[path] ?? (await session.loadPage(path));
      setDraft(d);
      setPublished(await api.getPage(session.entityRef, path));
    })().catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, path]);

  const merge = useMemo(
    () =>
      draft && published
        ? mergeText(draft.base, published.content, draft.content)
        : undefined,
    [draft, published],
  );
  const conflictCount =
    merge && !merge.clean
      ? merge.chunks.filter(c => c.kind === 'conflict').length
      : 0;
  const allChosen =
    conflictCount > 0 && choices.filter(Boolean).length === conflictCount;

  const apply = () => {
    if (!merge || !published || !draft) return;
    const content = merge.clean
      ? merge.content
      : resolveConflicts(
          merge.chunks,
          choices as Exclude<ChoiceState, undefined>[],
        );
    session.rebaseDraft(path, {
      base: published.content,
      content,
      baseSha: published.ref,
    });
    props.onClose(true);
  };

  const steps = [
    'What changed',
    ...(conflictCount ? ['Choose what to keep'] : []),
  ];
  return (
    <Dialog
      open={open}
      onClose={() => props.onClose(false)}
      maxWidth="lg"
      fullWidth
    >
      <DialogTitle>Review and update · {path}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{error.message}</Alert>}
        {!error && (!merge || !draft || !published) && <Progress />}
        {merge && draft && published && (
          <>
            <Stepper activeStep={step}>
              {steps.map(s => (
                <Step key={s}>
                  <StepLabel>{s}</StepLabel>
                </Step>
              ))}
            </Stepper>
            {step === 0 && (
              <>
                <Typography variant="body2" paragraph>
                  These changes were published since you started editing.
                  {merge.clean
                    ? ' They don’t overlap with yours, so your draft can include them as-is.'
                    : ` ${conflictCount} of them overlap with your edits.`}
                </Typography>
                <FriendlyDiff
                  before={draft.base}
                  after={published.content}
                  markdownExtensions={
                    session.project.profile.markdownExtensions
                  }
                />
              </>
            )}
            {step === 1 && !merge.clean && (
              <ConflictResolver
                chunks={merge.chunks}
                choices={choices}
                onChange={setChoices}
              />
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => props.onClose(false)}>Cancel</Button>
        {merge && step === 0 && !merge.clean && (
          <Button
            color="primary"
            variant="contained"
            onClick={() => setStep(1)}
          >
            Next
          </Button>
        )}
        {merge && (merge.clean || step === 1) && (
          <Button
            color="primary"
            variant="contained"
            onClick={apply}
            disabled={!merge.clean && !allChosen}
          >
            Update my draft
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
