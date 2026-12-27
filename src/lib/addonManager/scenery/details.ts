/**
 * What a scenery pack holds on disk: its size, its file count and its top two folder
 * levels. Read on request: an ortho pack runs to hundreds of thousands of files, so the
 * list never pays for this.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { SceneryDetails, SceneryTreeNode } from '../core/types';

/** Files counted before the walk gives up and reports a lower bound. */
const MAX_FILES = 400_000;
/** Children listed per folder in the tree, largest first. */
const MAX_CHILDREN = 40;
/** Folder levels the tree shows below the pack itself. */
const TREE_DEPTH = 2;

interface WalkState {
  fileCount: number;
  truncated: boolean;
}

async function walk(dir: string, depth: number, state: WalkState): Promise<SceneryTreeNode[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const nodes: SceneryTreeNode[] = [];
  for (const entry of entries) {
    if (state.truncated) break;
    const entryPath = path.join(dir, entry.name);
    // Links inside a pack are not followed: one that points back up would never end.
    if (entry.isDirectory()) {
      const children = await walk(entryPath, depth + 1, state);
      const sizeBytes = children.reduce((sum, child) => sum + child.sizeBytes, 0);
      nodes.push({
        name: entry.name,
        dir: true,
        sizeBytes,
        ...(depth + 1 < TREE_DEPTH ? { children: largest(children) } : {}),
      });
    } else if (entry.isFile()) {
      let sizeBytes = 0;
      try {
        sizeBytes = (await fs.promises.stat(entryPath)).size;
      } catch {
        // A file that vanished mid-walk counts for nothing.
      }
      state.fileCount++;
      if (state.fileCount >= MAX_FILES) state.truncated = true;
      nodes.push({ name: entry.name, dir: false, sizeBytes });
    }
  }
  return nodes;
}

function largest(nodes: SceneryTreeNode[]): SceneryTreeNode[] {
  return [...nodes]
    .sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name))
    .slice(0, MAX_CHILDREN);
}

/** Size, file count and top folders of the pack at `packPath` (a link to a pack is followed). */
export async function readSceneryDetails(packPath: string): Promise<SceneryDetails> {
  const state: WalkState = { fileCount: 0, truncated: false };
  let root = packPath;
  try {
    root = await fs.promises.realpath(packPath);
  } catch {
    // Walk the path as given; a missing pack yields an empty answer.
  }
  const nodes = await walk(root, 0, state);
  return {
    sizeBytes: nodes.reduce((sum, node) => sum + node.sizeBytes, 0),
    fileCount: state.fileCount,
    truncated: state.truncated,
    tree: largest(nodes),
  };
}
