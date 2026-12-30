// The Coordinator's Settings part: its goal, saved with Save, and how many threads may work at once, saved at the pick;
// read only for a reader who doesn't configure it.

import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import {
	type Access,
	CheckRow,
	ErrorLine,
	PickRow,
	RowList,
	RowNote,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./app.module.css";
import { CoordinatorAvatar } from "./avatars/coordinator-avatar.tsx";
import { GALLERY_IDS, GALLERY_PREFIX } from "./avatars/ids.ts";
import {
	CORNER_POSITIONS,
	CoordinatorExtras,
	type CoordinatorId,
	type CoordinatorKind,
	type CornerPosition,
	GOAL_MAX,
	LIMIT_MAX,
} from "./contract.ts";
import "./corner-avatar.css";
import { messages } from "./messages.ts";

/** What the part reads. */
export const SETTINGS_READ = ["goal", "limit"] as const;

const EXTRAS_MEMBERS = ["extras"] as const;

/** A Coordinator as Configure gives it. */
type Configure = Access<typeof CoordinatorKind.contract, "configure">;

/** The limits offered: each up to ten, then in steps; the one in effect is always among them. */
const LIMITS = [1, 2, 3, 4, 5, 6, 8, 10, 15, LIMIT_MAX];

/** The Settings part (see the file's head). */
export function CoordinatorSettings({
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof CoordinatorKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { goal, limit } = held.data;
	if (goal === null || limit === null)
		return <RowNote data={{ "data-coordinator-settings": "" }}>{t("guestNote")}</RowNote>;
	const configure = readOnly ? undefined : held.can.configure;
	if (configure === undefined)
		return (
			<RowList data={{ "data-coordinator-settings": "" }}>
				<TextRow empty={t("goalNone")} text={goal} whole />
				<ValueRow label={t("limit")} value={`${limit}`} />
			</RowList>
		);
	return (
		<Stack align="stretch" data-coordinator-settings="" gap="medium">
			<GoalField configure={configure} goal={goal} />
			<LimitPick configure={configure} limit={limit} />
			<ExtrasSettings coordinator={thing} />
		</Stack>
	);
}

const CORNER_LABELS: Readonly<Record<CornerPosition, string>> = {
	"top-right": "Top right",
	"top-left": "Top left",
	"bottom-right": "Bottom right",
	"bottom-left": "Bottom left",
	off: "Off",
};

const AVATAR_PX = 128;
const MAX_UPLOAD_BYTES = 1_000_000;

async function fileToAvatarDataUrl(file: File): Promise<string | null> {
	if (file.type === "image/gif" && file.size <= MAX_UPLOAD_BYTES) {
		return await new Promise<string | null>((resolve) => {
			const reader = new FileReader();
			reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
			reader.onerror = () => resolve(null);
			reader.readAsDataURL(file);
		});
	}
	try {
		const bitmap = await createImageBitmap(file);
		try {
			const side = Math.min(bitmap.width, bitmap.height);
			const sx = Math.round((bitmap.width - side) / 2);
			const sy = Math.round((bitmap.height - side) / 2);
			const canvas = document.createElement("canvas");
			canvas.width = AVATAR_PX;
			canvas.height = AVATAR_PX;
			canvas.getContext("2d")?.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
			return canvas.toDataURL("image/webp", 0.9);
		} finally {
			bitmap.close();
		}
	} catch {
		return null;
	}
}

function ExtrasSettings({ coordinator }: { readonly coordinator: CoordinatorId }) {
	const hold = useHeld(CoordinatorExtras, { coordinator }, EXTRAS_MEMBERS);
	const { overlap } = useAction();
	const [customDraft, setCustomDraft] = useState("");
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return <RowNote>Loading coordinator options…</RowNote>;
	const extras = hold.held.data.extras;
	const plain = hold.held.plain;

	const setAvatar = (avatar: string | null) => void overlap((ctx) => plain.update({ avatar }, ctx));
	const setCorner = (cornerAvatar: CornerPosition) => void overlap((ctx) => plain.update({ cornerAvatar }, ctx));

	return (
		<Stack align="stretch" gap="medium">
			<RowList>
				<CheckRow
					checked={extras.worktreePerThread}
					description="Create a dedicated git worktree and branch for each worker thread started by the coordinator."
					label="Force git worktree per thread"
					onChange={(checked) => void overlap((ctx) => plain.update({ worktreePerThread: checked }, ctx))}
				/>
				<CheckRow
					checked={extras.writeGuard}
					description="Block write and edit tool calls inside the coordinator's own session so it delegates code edits to workers."
					label="Hard coordinator write guard"
					onChange={(checked) => void overlap((ctx) => plain.update({ writeGuard: checked }, ctx))}
				/>
			</RowList>

			<Field.Root>
				<Field.Label>Avatar</Field.Label>
				<div className="coord-avatar-grid">
					{GALLERY_IDS.map((gid) => {
						const val = `${GALLERY_PREFIX}${gid}`;
						const selected = extras.avatar === val;
						return (
							<button
								className={selected ? "coord-avatar-tile selected" : "coord-avatar-tile"}
								key={gid}
								onClick={() => setAvatar(selected ? null : val)}
								title={gid}
								type="button"
							>
								<CoordinatorAvatar avatar={val} name={gid} size={32} track />
							</button>
						);
					})}
				</div>
				<div className="coord-avatar-row">
					<input
						className="coord-avatar-input"
						onChange={(e) => setCustomDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && customDraft.trim()) {
								setAvatar(customDraft.trim());
								setCustomDraft("");
							}
						}}
						placeholder="Emoji or image URL…"
						type="text"
						value={customDraft}
					/>
					<button
						className="coord-avatar-btn"
						onClick={() => {
							if (customDraft.trim()) {
								setAvatar(customDraft.trim());
								setCustomDraft("");
							}
						}}
						type="button"
					>
						Set
					</button>
					<label className="coord-avatar-btn">
						Upload
						<input
							accept="image/*"
							hidden
							onChange={(e) => {
								const file = e.target.files?.[0];
								if (!file) return;
								void fileToAvatarDataUrl(file).then((url) => {
									if (url) setAvatar(url);
								});
							}}
							type="file"
						/>
					</label>
					{extras.avatar ? (
						<button className="coord-avatar-btn" onClick={() => setAvatar(null)} type="button">
							Clear
						</button>
					) : null}
				</div>
			</Field.Root>

			<Field.Root>
				<Field.Label>Corner avatar in pane</Field.Label>
				<div className="coord-avatar-row">
					{CORNER_POSITIONS.map((pos) => (
						<button
							className={extras.cornerAvatar === pos ? "coord-avatar-btn active" : "coord-avatar-btn"}
							key={pos}
							onClick={() => setCorner(pos)}
							type="button"
						>
							{CORNER_LABELS[pos]}
						</button>
					))}
				</div>
			</Field.Root>
		</Stack>
	);
}

/** The goal: what is typed stays until it is saved, also when a save is refused. */
function GoalField({ goal, configure }: { readonly goal: string; readonly configure: Configure }) {
	const { t } = useMessages(messages);
	const action = useAction(configure);
	const [draft, setDraft] = useState<string>();
	const save = async () => {
		if (draft === undefined) return;
		const saved = await action.run((ctx) => configure.setGoal({ goal: draft.trim() }, ctx));
		if (saved.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	return (
		<div className={styles.goalField}>
			<Field.Root>
				<Field.Label>{t("goalLabel")}</Field.Label>
				<TextArea
					data-coordinator-goal=""
					maxLength={GOAL_MAX}
					onValueChange={setDraft}
					rows={4}
					value={draft ?? goal}
				/>
				<Field.Description>{t("goalUse")}</Field.Description>
			</Field.Root>
			<ErrorLine text={action.error} />
			{draft === undefined || draft.trim() === goal ? null : (
				<Button data-coordinator-save="" onClick={() => void save()} pending={action.pending}>
					{t("save")}
				</Button>
			)}
		</div>
	);
}

/** How many threads may work at once. */
function LimitPick({ limit, configure }: { readonly limit: number; readonly configure: Configure }) {
	const { t } = useMessages(messages);
	const action = useAction(configure);
	const offered = [...new Set([...LIMITS, limit])].sort((a, b) => a - b);
	return (
		<div>
			<RowList>
				<PickRow
					data={{ "data-coordinator-limit": "" }}
					description={t("limitUse")}
					label={t("limit")}
					onPick={(value) => void action.run((ctx) => configure.setLimit({ limit: Number(value) }, ctx))}
					options={offered.map((value) => ({ value: `${value}`, label: `${value}` }))}
					pending={action.pending}
					presentation="dropdown"
					value={`${limit}`}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</div>
	);
}
