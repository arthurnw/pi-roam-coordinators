// Coding rail header section: adds the "Coordinators | All" toggle directly inside pi.coding's rail (desktop & mobile).
// In "all" mode, Coding's native rail is untouched. In "coordinators" mode, CSS hides Coding's [data-coding-browse]
// (preserving its scroll and folds) and displays CoordinatorsRailList in its place.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AddThing, useSheet } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { CoordinatedWorkspace } from "./contract.ts";
import { usePiToMakeIn } from "./coordinators.ts";
import { CoordinatorsRailList, RailModeToggle } from "./rail-lists.tsx";
import { useRailMode } from "./rail-mode.ts";
import "./rail-drawer.css";

const NEW_SHEET = "coding-rail-new-coordinator";

export function CodingRailModeSection(_props: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const [mode, setMode] = useRailMode("all");
	const route = useRoute();
	const pi = usePiToMakeIn();
	const sheet = useSheet();
	const activePath: readonly WorkspaceId[] = route.kind === "target" ? route.path : [];

	return (
		<div data-coordinator-coding-toggle="" data-mode={mode}>
			<RailModeToggle
				mode={mode}
				onChange={setMode}
				onNew={mode === "coordinators" && pi ? () => sheet.open(NEW_SHEET) : undefined}
			/>
			{mode === "coordinators" ? <CoordinatorsRailList activePath={activePath} /> : null}
			{sheet.isOpen(NEW_SHEET) && pi !== undefined ? (
				<AddThing
					onAdded={sheet.close}
					onClose={sheet.close}
					opens
					start={{ kind: CoordinatedWorkspace.name }}
					workspace={pi}
				/>
			) : null}
		</div>
	);
}
