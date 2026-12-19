// Parameter-draft derivations factored out of App.tsx. Builds the full set of
// values derived from the live draft pool: the draft entries (snapshot values
// overlaid with pending edits), an id-keyed map, the status summary, the staged
// and invalid subsets, their grouped views, and the reboot-required staged
// subset. Output values are byte-identical to the inline App.tsx originals.

import { useMemo } from 'react'

import type { ParameterDefinition } from '@arduconfig/param-metadata'

import {
  type ConfiguratorSnapshot,
  deriveParameterDraftEntries,
  groupParameterDraftEntries,
  summarizeParameterDraftEntries
} from '@arduconfig/ardupilot-core'

import { draftNeedsReboot } from '../view-models/draft-reboot'
import type { ParameterDraftValues } from './use-parameter-drafts'

export function useParameterDraftDerivations(input: {
  snapshot: ConfiguratorSnapshot
  editedValues: ParameterDraftValues
  enumOverrides?: ReadonlySet<string>
  /**
   * The definitions the Parameters page SHOWS (curated + upstream + the Stratos overlay). The
   * snapshot's own definitions come from the runtime's base catalog, which lacks what only the
   * overlay knows (Stratos RCx_OPTION 251 and the like); checking a value against them flagged
   * valid Stratos values as "outside the known enum values".
   */
  catalogParameters?: Readonly<Record<string, ParameterDefinition>>
}) {
  const { snapshot, editedValues, enumOverrides, catalogParameters } = input

  const parametersWithCatalog = useMemo(
    () =>
      catalogParameters
        ? snapshot.parameters.map((parameter) => {
            const shown = catalogParameters[parameter.id]
            return shown ? { ...parameter, definition: { ...parameter.definition, ...shown } } : parameter
          })
        : snapshot.parameters,
    [snapshot.parameters, catalogParameters]
  )
  const parameterDraftEntries = useMemo(
    () => deriveParameterDraftEntries(parametersWithCatalog, editedValues, enumOverrides),
    [editedValues, parametersWithCatalog, enumOverrides]
  )
  const parameterDraftById = useMemo(
    () => new Map(parameterDraftEntries.map((entry) => [entry.id, entry])),
    [parameterDraftEntries]
  )
  const parameterDraftSummary = useMemo(() => summarizeParameterDraftEntries(parameterDraftEntries), [parameterDraftEntries])
  const stagedParameterDrafts = useMemo(
    () => parameterDraftEntries.filter((entry) => entry.status === 'staged'),
    [parameterDraftEntries]
  )
  const invalidParameterDrafts = useMemo(
    () => parameterDraftEntries.filter((entry) => entry.status === 'invalid'),
    [parameterDraftEntries]
  )
  // The review list keeps a row for every TOUCHED param — staged (will write)
  // AND unchanged (edited back to the current value). Without 'unchanged' the
  // row vanished the instant a typed value matched the original, yanking the
  // input out from under the operator mid-edit (the "param disappears" bug that
  // led to a wrong value being committed). Unchanged rows render muted and are
  // never written; only Discard removes them.
  const stagedParameterGroups = useMemo(
    () => groupParameterDraftEntries(parameterDraftEntries, ['staged', 'unchanged']),
    [parameterDraftEntries]
  )
  const invalidParameterGroups = useMemo(
    () => groupParameterDraftEntries(parameterDraftEntries, ['invalid']),
    [parameterDraftEntries]
  )
  const motPwmType = input.snapshot.parameters.find((parameter) => parameter.id === 'MOT_PWM_TYPE')?.value
  const rebootRequiredDrafts = useMemo(
    () => stagedParameterDrafts.filter((draft) => draftNeedsReboot(draft, motPwmType)),
    [stagedParameterDrafts, motPwmType]
  )

  return {
    parameterDraftEntries,
    parameterDraftById,
    parameterDraftSummary,
    stagedParameterDrafts,
    invalidParameterDrafts,
    stagedParameterGroups,
    invalidParameterGroups,
    rebootRequiredDrafts
  }
}
