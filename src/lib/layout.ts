import { Graph, layout as dagreLayout } from '@dagrejs/dagre';
import type { PeopleById } from '../types/person';
import { dateSortKey } from './dates';

export const NODE_WIDTH = 224;
export const NODE_HEIGHT = 76;
export const SPOUSE_GAP = 28;
export const ROW_GAP = 120;
const ROW_HEIGHT = NODE_HEIGHT + ROW_GAP;
const UNIT_GAP = 40;
const COMPONENT_GAP = 160;
// Packed families are laid out in rows about this many times wider than tall, which suits landscape screens.
const PACKING_ASPECT = 2;

export interface Point {
  x: number;
  y: number;
}

export interface TreeLayout {
  positions: Map<string, Point>;
  generations: Map<string, number>;
  generationCount: number;
}

interface ComponentLayout {
  positions: Map<string, Point>;
  generations: Map<string, number>;
  width: number;
  height: number;
  depth: number;
  size: number;
}

function findComponents(people: PeopleById): string[][] {
  const visited = new Set<string>();
  const components: string[][] = [];
  for (const id of people.keys()) {
    if (visited.has(id)) continue;
    const component: string[] = [];
    const queue = [id];
    visited.add(id);
    while (queue.length) {
      const current = queue.shift()!;
      component.push(current);
      const person = people.get(current)!;
      for (const next of [...person.parents, ...person.children, ...person.spouses]) {
        if (people.has(next) && !visited.has(next)) { visited.add(next); queue.push(next); }
      }
    }
    components.push(component);
  }
  return components;
}

function byBirth(people: PeopleById) {
  return (a: string, b: string) => (dateSortKey(people.get(a)!.birthDate) ?? Number.MAX_SAFE_INTEGER) - (dateSortKey(people.get(b)!.birthDate) ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b);
}

// A unit is everyone joined by marriages: drawn as one block so spouses always sit side by side.
function buildUnits(component: string[], people: PeopleById): string[][] {
  const assigned = new Set<string>();
  const units: string[][] = [];
  for (const id of [...component].sort(byBirth(people))) {
    if (assigned.has(id)) continue;
    const members: string[] = [];
    const stack = [id];
    assigned.add(id);
    while (stack.length) {
      const current = stack.pop()!;
      members.push(current);
      for (const spouse of people.get(current)!.spouses) if (people.has(spouse) && !assigned.has(spouse)) { assigned.add(spouse); stack.push(spouse); }
    }
    units.push(orderMembers(members, people));
  }
  return units;
}

// Keeps every married pair adjacent: a chain of remarriages is laid out along the chain, and someone with several spouses sits in the middle of them.
function orderMembers(members: string[], people: PeopleById): string[] {
  if (members.length === 1) return members;
  const inUnit = new Set(members);
  const spousesIn = (id: string) => people.get(id)!.spouses.filter((s) => inUnit.has(s));
  if (members.length === 2) return [...members].sort((a, b) => Number(people.get(b)!.gender === 'M') - Number(people.get(a)!.gender === 'M'));
  const isChain = members.every((id) => spousesIn(id).length <= 2);
  if (isChain) {
    const start = members.find((id) => spousesIn(id).length === 1) ?? members[0]!;
    const order = [start];
    const seen = new Set(order);
    for (let current = start; ;) {
      const next = spousesIn(current).find((s) => !seen.has(s));
      if (!next) break;
      order.push(next);
      seen.add(next);
      current = next;
    }
    return order.length === members.length ? order : members;
  }
  const hub = [...members].sort((a, b) => spousesIn(b).length - spousesIn(a).length)[0]!;
  const others = members.filter((m) => m !== hub);
  const half = Math.ceil(others.length / 2);
  return [...others.slice(0, half), hub, ...others.slice(half)];
}

function unitWidth(size: number): number {
  return size * NODE_WIDTH + (size - 1) * SPOUSE_GAP;
}

interface SiblingGroup {
  units: Set<string>;
  rankOf: Map<string, { birth: number; index: number }>;
}

// For each family, its children's blocks with the key they are ordered by: birth year, unknown years last in their original order.
function siblingGroups(units: string[][], unitOf: Map<string, number>, people: PeopleById): SiblingGroup[] {
  const groups: SiblingGroup[] = [];
  units.forEach((members, parentUnit) => {
    const rankOf = new Map<string, { birth: number; index: number }>();
    for (const id of members) for (const childId of people.get(id)!.children) {
      const unit = unitOf.get(childId);
      if (unit === undefined || unit === parentUnit || rankOf.has(String(unit))) continue;
      rankOf.set(String(unit), { birth: dateSortKey(people.get(childId)!.birthDate) ?? Number.POSITIVE_INFINITY, index: rankOf.size });
    }
    if (rankOf.size > 1) groups.push({ units: new Set(rankOf.keys()), rankOf });
  });
  // A couple who are both someone's children joins two families and stands where they meet, and so do the parents it descends from: ordering
  // either by birth among their siblings pulls the link into the middle of one family, far from the other. They keep the place crossing
  // reduction gave them; only their siblings are ordered by birth around them.
  const anchored = new Set<string>();
  units.forEach((_, unit) => {
    const parents = parentUnitsOf(unit, units, unitOf, people);
    if (parents.length < 2) return;
    anchored.add(String(unit));
    parents.forEach((parent) => anchored.add(String(parent)));
  });
  for (const group of groups) for (const unit of anchored) group.units.delete(unit);
  return groups;
}

function parentUnitsOf(unit: number, units: string[][], unitOf: Map<string, number>, people: PeopleById): number[] {
  return [...new Set(units[unit]!.flatMap((id) => people.get(id)!.parents).map((id) => unitOf.get(id)).filter((u): u is number => u !== undefined && u !== unit))];
}

// Two families joined by a marriage usually cannot both stand next to the couple: each parent couple sits among its own siblings and in-laws.
// The couple then stands with the family of whichever partner is closer to the person the tree is about, at the edge facing the other family,
// instead of halfway between, where it would be among strangers and away from both sets of siblings.
function homeFamilies(units: string[][], unitOf: Map<string, number>, people: PeopleById, focusId: string | undefined): Map<string, string> {
  const home = new Map<string, string>();
  if (!focusId || !people.has(focusId)) return home;
  const distance = new Map<string, number>([[focusId, 0]]);
  const queue = [focusId];
  while (queue.length) {
    const current = queue.shift()!;
    const person = people.get(current)!;
    for (const next of [...person.parents, ...person.children, ...person.spouses]) if (people.has(next) && !distance.has(next)) { distance.set(next, distance.get(current)! + 1); queue.push(next); }
  }
  const unitDistance = (unit: number) => Math.min(...units[unit]!.map((id) => distance.get(id) ?? Number.POSITIVE_INFINITY));
  units.forEach((_, unit) => {
    const parents = parentUnitsOf(unit, units, unitOf, people).sort((a, b) => unitDistance(a) - unitDistance(b));
    if (parents.length > 1 && unitDistance(parents[0]!) < unitDistance(parents[1]!)) home.set(String(unit), String(parents[0]));
  });
  return home;
}

type OrderGraph = { nodes(): string[]; node(v: string): { rank?: number; order?: number; dummy?: string }; predecessors(v: string): string[] | undefined | void };

// Dagre only treats ordering constraints as hints, so siblings are put oldest-to-youngest after its crossing reduction:
// row by row, each sibling group is permuted within the slots it already occupies, and the row below is re-sorted under the new
// order (by the average position of each block's parents) so children follow their parents and lines do not cross.
// Parents are found through the placeholder nodes dagre puts on lines that skip a row: the placeholders' own positions tie a child of one family
// with a couple who are children of two, which left an in-law's sibling among the other family's children.
function enforceSiblingOrder(graph: OrderGraph, groups: SiblingGroup[], homeOf: Map<string, string>): string[][] {
  const realParent = (v: string): string => { let current = v; while (graph.node(current).dummy) { const above = graph.predecessors(current) || []; if (!above.length) break; current = above[0]!; } return current; };
  const rows: string[][] = [];
  for (const v of graph.nodes()) {
    const label = graph.node(v);
    if (label.rank === undefined) continue;
    (rows[label.rank] ??= []).push(v);
  }
  rows.forEach((row, rank) => {
    if (!row) return;
    row.sort((a, b) => graph.node(a).order! - graph.node(b).order!);
    if (rank > 0) {
      const barycenter = new Map<string, number>();
      for (const v of row) {
        const parentIds = (graph.predecessors(v) || []).map(realParent);
        const parents = parentIds.map((p) => graph.node(p).order!);
        if (!parents.length) continue;
        const average = parents.reduce((a, b) => a + b, 0) / parents.length;
        const home = homeOf.get(v);
        barycenter.set(v, home && parentIds.includes(home) ? graph.node(home).order! + (average > graph.node(home).order! ? 0.49 : -0.49) : average);
      }
      const movable = row.filter((v) => barycenter.has(v));
      const sorted = [...movable].sort((a, b) => barycenter.get(a)! - barycenter.get(b)! || graph.node(a).order! - graph.node(b).order!);
      let next = 0;
      for (let i = 0; i < row.length; i++) if (barycenter.has(row[i]!)) row[i] = sorted[next++]!;
    }
    for (const group of groups) {
      const slots = row.map((v, i) => (group.units.has(v) ? i : -1)).filter((i) => i >= 0);
      if (slots.length < 2) continue;
      const ordered = slots.map((i) => row[i]!).sort((a, b) => { const ra = group.rankOf.get(a)!; const rb = group.rankOf.get(b)!; return ra.birth - rb.birth || ra.index - rb.index; });
      slots.forEach((slot, i) => { row[slot] = ordered[i]!; });
    }
    row.forEach((v, i) => { graph.node(v).order = i; });
  });
  return rows.filter(Boolean).map((row) => row.filter((v) => !graph.node(v).dummy)).filter((row) => row.length);
}

// Dagre's own x placement keeps lines straight through its placeholder nodes, which spreads a family's children far apart whenever one of them
// marries into a family drawn elsewhere. Instead each row keeps the order chosen above, and every block is put as close as that order allows to
// the middle of the blocks it is linked to: sweeping down towards parents, up towards children, and finally towards both. A row is solved exactly
// as a weighted isotonic regression (pool adjacent violators) on positions shifted by the minimum spacing.
function placeRows(rows: string[][], widthOf: (v: string) => number, above: Map<string, string[]>, below: Map<string, string[]>): Map<string, number> {
  const x = new Map<string, number>();
  for (const row of rows) { let left = 0; for (const v of row) { x.set(v, left + widthOf(v) / 2); left += widthOf(v) + UNIT_GAP; } }
  const place = (row: string[], linked: (v: string) => string[]) => {
    const offsets: number[] = [];
    row.forEach((v, i) => offsets.push(i ? offsets[i - 1]! + (widthOf(row[i - 1]!) + widthOf(v)) / 2 + UNIT_GAP : 0));
    const blocks: { value: number; weight: number; count: number }[] = [];
    row.forEach((v, i) => {
      const ids = linked(v);
      const target = ids.length ? ids.reduce((sum, id) => sum + x.get(id)!, 0) / ids.length : x.get(v)!;
      blocks.push({ value: target - offsets[i]!, weight: ids.length || 1, count: 1 });
      while (blocks.length > 1 && blocks[blocks.length - 2]!.value > blocks[blocks.length - 1]!.value) {
        const last = blocks.pop()!;
        const prev = blocks[blocks.length - 1]!;
        prev.value = (prev.value * prev.weight + last.value * last.weight) / (prev.weight + last.weight);
        prev.weight += last.weight;
        prev.count += last.count;
      }
    });
    let i = 0;
    for (const block of blocks) for (let k = 0; k < block.count; k++, i++) x.set(row[i]!, block.value + offsets[i]!);
  };
  const parentsOf = (v: string) => above.get(v) ?? [];
  const childrenOf = (v: string) => below.get(v) ?? [];
  for (let sweep = 0; sweep < 3; sweep++) {
    for (const row of rows) place(row, parentsOf);
    for (const row of [...rows].reverse()) place(row, childrenOf);
  }
  for (const row of rows) place(row, (v) => [...parentsOf(v), ...childrenOf(v)]);
  return x;
}

function layoutComponent(component: string[], people: PeopleById, focusId: string | undefined): ComponentLayout {
  const units = buildUnits(component, people);
  const unitOf = new Map<string, number>();
  units.forEach((members, index) => members.forEach((id) => unitOf.set(id, index)));

  const graph = new Graph();
  graph.setGraph({ rankdir: 'TB', nodesep: UNIT_GAP, edgesep: 20, ranksep: ROW_GAP, ranker: 'network-simplex' });
  graph.setDefaultEdgeLabel(() => ({}));
  units.forEach((members, index) => graph.setNode(String(index), { width: unitWidth(members.length), height: NODE_HEIGHT }));
  units.forEach((members, index) => {
    for (const id of members) for (const childId of people.get(id)!.children) {
      const childUnit = unitOf.get(childId);
      if (childUnit === undefined || childUnit === index) continue;
      graph.setEdge(String(index), String(childUnit), { minlen: 1, weight: 1 });
    }
  });
  const groups = siblingGroups(units, unitOf, people);
  const homeOf = homeFamilies(units, unitOf, people, focusId);
  let rows: string[][] = [];
  dagreLayout(graph, { customOrder: (layered, order) => { order(layered); rows = enforceSiblingOrder(layered as unknown as OrderGraph, groups, homeOf); } });
  const above = new Map<string, string[]>();
  const below = new Map<string, string[]>();
  for (const edge of graph.edges()) {
    if (homeOf.has(edge.w) && homeOf.get(edge.w) !== edge.v) continue;
    (above.get(edge.w) ?? above.set(edge.w, []).get(edge.w)!).push(edge.v);
    (below.get(edge.v) ?? below.set(edge.v, []).get(edge.v)!).push(edge.w);
  }
  const centerX = placeRows(rows, (v) => unitWidth(units[Number(v)]!.length), above, below);

  const positions = new Map<string, Point>();
  units.forEach((members, index) => {
    const node = graph.node(String(index)) as { x: number; y: number };
    const left = (centerX.get(String(index)) ?? node.x) - unitWidth(members.length) / 2;
    members.forEach((id, i) => positions.set(id, { x: left + i * (NODE_WIDTH + SPOUSE_GAP), y: node.y - NODE_HEIGHT / 2 }));
  });
  sideSpousesTowardTheirParents(units, positions, people);

  const xs = [...positions.values()].map((p) => p.x);
  const ys = [...positions.values()].map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const generations = new Map<string, number>();
  for (const [id, point] of positions) {
    positions.set(id, { x: point.x - minX, y: point.y - minY });
    generations.set(id, Math.round((point.y - minY) / ROW_HEIGHT));
  }
  const depth = Math.max(...generations.values()) + 1;
  return { positions, generations, width: Math.max(...xs) - minX + NODE_WIDTH, height: (depth - 1) * ROW_HEIGHT + NODE_HEIGHT, depth, size: component.length };
}

// In a couple, the partner whose parents are drawn to the left should stand on the left, so both parent lines stay short and do not cross.
function sideSpousesTowardTheirParents(units: string[][], positions: Map<string, Point>, people: PeopleById) {
  const parentsX = (id: string) => {
    const xs = people.get(id)!.parents.map((p) => positions.get(p)?.x).filter((x): x is number => x !== undefined);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined;
  };
  for (const members of units) {
    if (members.length !== 2) continue;
    const [a, b] = members as [string, string];
    const pa = parentsX(a);
    const pb = parentsX(b);
    const center = (positions.get(a)!.x + positions.get(b)!.x) / 2;
    const swap = pa !== undefined && pb !== undefined ? pa > pb : pa !== undefined ? pa > center : pb !== undefined ? pb < center : false;
    if (!swap) continue;
    const pointA = positions.get(a)!;
    positions.set(a, positions.get(b)!);
    positions.set(b, pointA);
    members.reverse();
  }
}

// Shelf packing: largest families first, filling rows up to a target width so many small families do not stretch into one endless line.
function packComponents(layouts: ComponentLayout[]): { offsets: Point[]; generationCount: number } {
  const order = layouts.map((_, i) => i).sort((a, b) => layouts[b]!.size - layouts[a]!.size);
  const area = layouts.reduce((sum, l) => sum + (l.width + COMPONENT_GAP) * (l.height + COMPONENT_GAP), 0);
  const targetWidth = Math.max(...layouts.map((l) => l.width), Math.sqrt(area * PACKING_ASPECT));
  const offsets: Point[] = new Array(layouts.length);
  let x = 0;
  let y = 0;
  let shelfHeight = 0;
  for (const index of order) {
    const l = layouts[index]!;
    if (x > 0 && x + l.width > targetWidth) { x = 0; y += shelfHeight + COMPONENT_GAP; shelfHeight = 0; }
    offsets[index] = { x, y };
    x += l.width + COMPONENT_GAP;
    shelfHeight = Math.max(shelfHeight, l.height);
  }
  return { offsets, generationCount: Math.max(0, ...layouts.map((l) => l.depth)) };
}

export function computeLayout(people: PeopleById, focusId?: string): TreeLayout {
  const layouts = findComponents(people).map((component) => layoutComponent(component, people, focusId));
  const { offsets, generationCount } = packComponents(layouts);
  const positions = new Map<string, Point>();
  const generations = new Map<string, number>();
  layouts.forEach((l, index) => {
    const offset = offsets[index]!;
    for (const [id, point] of l.positions) positions.set(id, { x: point.x + offset.x, y: point.y + offset.y });
    for (const [id, gen] of l.generations) generations.set(id, gen);
  });
  return { positions, generations, generationCount };
}

