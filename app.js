const SQRT_THREE = Math.sqrt(3);
const DEFAULT_SINGLE_VOLTAGE = 230;
const DEFAULT_THREE_VOLTAGE = 400;
const SAVED_PROJECTS_KEY = "haloPowerCalculatorProjects";
const DRAFT_PROJECT_KEY = "haloPowerCalculatorDraft";
const PROJECTS_ENDPOINT = "/api/projects.js";
const DISTROS_ENDPOINT = "/api/distros.js";
const DEFAULT_SINGLE_PHASE_SUPPLIES = [13, 16, 32, 63, 125];
const DEFAULT_THREE_PHASE_SUPPLIES = [16, 32, 63, 125, 200, 400];

var supplyAvailability = {
  single: [...DEFAULT_SINGLE_PHASE_SUPPLIES],
  three: [...DEFAULT_THREE_PHASE_SUPPLIES]
};

var appState = {
  draft: null,
  projects: []
};

var appDistros = [];
var powerPlanState = defaultPowerPlanState();
var powerPlanExportOrientation = "tree";

var persistTimer = null;
var plannerDragState = null;
var plannerLinkState = {
  fromNodeId: null
};
var plannerHoveredLinkId = null;

const EQUIPMENT_PRESETS = {
  custom: {
    title: "Power Calculator - Custom Build",
    powerFactor: 0.8,
    hasSinglePhasePower: true,
    hasThreePhasePower: true,
    groups: [
      {
        name: "Group 1",
        items: [
          { item: "Starter item", qty: 1, watts: 100, demandPercent: 100 }
        ]
      }
    ]
  },
};

function singlePhaseSupplies() {
  return supplyAvailability.single.map((amps) => ({
    name: `${amps}A/1P`,
    phase: "single",
    voltage: DEFAULT_SINGLE_VOLTAGE,
    amps
  }));
}

function threePhaseSupplies() {
  return supplyAvailability.three.map((amps) => ({
    name: `${amps}A/3P`,
    phase: "three",
    voltage: DEFAULT_THREE_VOLTAGE,
    amps
  }));
}

function allSupplyCatalog() {
  return [...singlePhaseSupplies(), ...threePhaseSupplies()];
}

function supplyLabel(supply) {
  return `${supply.amps}A/${supply.phase === "three" ? "3P" : "1P"}`;
}

function distroOutputCount(outputs = []) {
  return outputs.reduce((sum, output) => sum + Math.max(numericValue(output.qty), 0), 0);
}

function buildDistroName(inputSupply, outputs = []) {
  const inputLabel = distroInputSummary(inputSupply);
  const outputLabel = distroOutputsSummary(outputs);
  return `${inputLabel} - ${outputLabel}`;
}

function distroSupplyDisplayLabel(supply) {
  const value = String(supply || "").trim();
  if (!value) return "";
  return value.replace(/\/1P$/i, "");
}

function distroInputSummary(inputSupply) {
  return `1 x ${distroSupplyDisplayLabel(inputSupply) || "Choose input"}`;
}

function distroOutputsSummary(outputs = []) {
  if (!outputs.length) return "No outputs";
  return outputs.map((output) => {
    const qty = Math.max(numericValue(output.qty), 1);
    const compactSupply = distroSupplyDisplayLabel(output.supply);
    return output.supply
      ? `${qty}x${compactSupply}`
      : `${qty}xChoose output`;
  }).join(", ");
}

function renderSupplySelectOptions(select, options, currentValue = "", includeBlank = true) {
  const optionMarkup = options.map((supply) => `<option value="${supply.name}">${supplyLabel(supply)}</option>`).join("");
  select.innerHTML = `${includeBlank ? '<option value="">Choose supply</option>' : ""}${optionMarkup}`;
  if (currentValue && options.some((supply) => supply.name === currentValue)) {
    select.value = currentValue;
  } else if (!includeBlank && options[0]) {
    select.value = options[0].name;
  }
}

const elements = {
  projectDate: document.querySelector("#project-date"),
  projectTitle: document.querySelector("#project-title"),
  venueName: document.querySelector("#venue-name"),
  powerFactor: document.querySelector("#power-factor"),
  save: document.querySelector("#save-button"),
  load: document.querySelector("#load-button"),
  reset: document.querySelector("#reset-button"),
  exportPdf: document.querySelector("#export-pdf-button"),
  addRow: document.querySelector("#add-row"),
  addDistro: document.querySelector("#add-distro"),
  groupList: document.querySelector("#group-list"),
  distroList: document.querySelector("#distro-list"),
  groupTemplate: document.querySelector("#group-template"),
  distroTemplate: document.querySelector("#distro-template"),
  distroOutputTemplate: document.querySelector("#distro-output-template"),
  distroDialog: document.querySelector("#distro-dialog"),
  closeDistroDialog: document.querySelector("#close-distro-dialog"),
  cancelDistroEdit: document.querySelector("#cancel-distro-edit"),
  saveDistro: document.querySelector("#save-distro"),
  addDistroOutput: document.querySelector("#add-distro-output"),
  distroNamePreview: document.querySelector("#distro-name-preview"),
  distroInputFeed: document.querySelector("#distro-input-feed"),
  distroImageUrl: document.querySelector("#distro-image-url"),
  distroEditorOutputs: document.querySelector("#distro-editor-outputs"),
  kitItemTemplate: document.querySelector("#kit-item-template"),
  equipmentTotalKw: document.querySelector("#equipment-total-kw"),
  loadDialog: document.querySelector("#load-dialog"),
  closeLoadDialog: document.querySelector("#close-load-dialog"),
  savedProjectList: document.querySelector("#saved-project-list"),
  statusPanel: document.querySelector("#status-panel"),
  loadGroupsTab: document.querySelector("#load-groups-tab"),
  distroTab: document.querySelector("#distro-tab"),
  powerPlanTab: document.querySelector("#power-plan-tab"),
  powerPlanExportTab: document.querySelector("#power-plan-export-tab"),
  loadGroupsPanel: document.querySelector("#load-groups-panel"),
  distroPanel: document.querySelector("#distro-panel"),
  powerPlanPanel: document.querySelector("#power-plan-panel"),
  powerPlanExportPanel: document.querySelector("#power-plan-export-panel"),
  plannerSourceToolbar: document.querySelector("#planner-source-toolbar"),
  plannerDistroList: document.querySelector("#planner-distro-list"),
  plannerGroupList: document.querySelector("#planner-group-list"),
  plannerCanvas: document.querySelector("#planner-canvas"),
  plannerCanvasSurface: document.querySelector("#planner-canvas-surface"),
  plannerLinkLayer: document.querySelector("#planner-link-layer"),
  plannerNodesLayer: document.querySelector("#planner-nodes-layer"),
  plannerSmartBalance: document.querySelector("#planner-smart-balance"),
  powerPlanExportRotate: document.querySelector("#power-plan-export-rotate"),
  powerPlanExportContent: document.querySelector("#power-plan-export-content")
};

const floatingTooltip = document.createElement("div");
floatingTooltip.className = "floating-tooltip";
floatingTooltip.setAttribute("role", "tooltip");
document.body.append(floatingTooltip);

function numericValue(value) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? Math.max(number, 0) : 0;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function slugify(value) {
  return (value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
}

function projectKeyParts(date, project, venue) {
  return [
    slugify(date) || "undated",
    slugify(project) || "untitled_project",
    slugify(venue) || "untitled_venue"
  ];
}

function activePowerFactor() {
  const raw = String(elements.powerFactor.value ?? "").trim();
  if (!raw) return 1;
  const value = numericValue(raw);
  return value >= 0.1 ? clamp(value, 0.1, 1) : 1;
}

function formatPowerFactor(value) {
  const numeric = numericValue(value);
  return (numeric >= 0.1 ? clamp(numeric, 0.1, 1) : 1).toFixed(1);
}

function formatNumber(value, digits = 0) {
  return value.toLocaleString("en-GB", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function formatKw(value) {
  return `${formatNumber(value, value >= 10 ? 1 : 2)} kW`;
}

function formatAmps(value) {
  return `${formatNumber(value, value >= 10 ? 1 : 2)}A`;
}

function formatVolts(value) {
  return `${formatNumber(value)} V`;
}

function itemKw(item) {
  return (numericValue(item.watts) * numericValue(item.qty) * clamp(numericValue(item.demandPercent), 0, 100)) / 100000;
}

function groupKw(group) {
  return group.items.reduce((sum, item) => sum + itemKw(item), 0);
}

function savedProjects() {
  return appState.projects;
}

function storeSavedProjects(projects) {
  appState.projects = Array.isArray(projects) ? projects : [];
  queuePersistState();
}

function wattsFromLegacyCurrent({ phase, voltage, current, powerFactor }) {
  const multiplier = phase === "three" ? SQRT_THREE : 1;
  return Math.round(multiplier * numericValue(voltage) * numericValue(current) * clamp(numericValue(powerFactor), 0, 1));
}

function normalizeLegacyItem(row = {}) {
  const watts = row.watts ?? row.draw ?? (
    row.current != null
      ? wattsFromLegacyCurrent({
        phase: row.phase,
        voltage: row.voltage ?? (row.phase === "three" ? DEFAULT_THREE_VOLTAGE : DEFAULT_SINGLE_VOLTAGE),
        current: row.current,
        powerFactor: row.powerFactor ?? 1
      })
      : 0
  );

  return {
    item: row.item ?? "",
    qty: row.qty ?? 1,
    watts,
    demandPercent: row.demandPercent ?? row.usePercent ?? 100
  };
}

function createGroupId() {
  return `group_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeGroups(project = {}) {
  if (Array.isArray(project.groups)) {
    return project.groups.map((group, index) => ({
      id: group.id || `group_${index + 1}_${slugify(group.name || "kit_group")}`,
      name: group.name || `Kit group ${index + 1}`,
      selectedSupply: group.selectedSupply || "",
      supplyCount: Math.max(numericValue(group.supplyCount ?? 1), 1),
      items: Array.isArray(group.items) ? group.items.map(normalizeLegacyItem) : []
    }));
  }

  if (Array.isArray(project.rows)) {
    return [{
      id: createGroupId(),
      name: "Equipment Load",
      selectedSupply: "",
      supplyCount: 1,
      items: project.rows.map(normalizeLegacyItem)
    }];
  }

  return [];
}

function normalizeDistroOutput(output = {}) {
  return {
    id: output.id || `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    supply: output.supply || "",
    qty: Math.max(numericValue(output.qty ?? 1), 1)
  };
}

function normalizeDistros(project = {}) {
  if (!Array.isArray(project.distros)) return [];
  return project.distros.map((distro, index) => ({
    id: distro.id || `distro_${index + 1}_${slugify(distro.name || "distro")}`,
    inputSupply: distro.inputSupply || "",
    imageUrl: distro.imageUrl || "",
    outputs: Array.isArray(distro.outputs) ? distro.outputs.map(normalizeDistroOutput) : [],
    name: distro.name || buildDistroName(distro.inputSupply || "", Array.isArray(distro.outputs) ? distro.outputs : [])
  }));
}

function defaultPowerPlanState() {
  return {
    nodes: [],
    links: []
  };
}

function createPlannerNodeId() {
  return `planner_node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function createPlannerLinkId() {
  return `planner_link_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizePowerPlanState(powerPlan = {}) {
  const rawNodes = Array.isArray(powerPlan?.nodes) ? powerPlan.nodes : [];
  const rawLinks = Array.isArray(powerPlan?.links) ? powerPlan.links : [];

  return {
    nodes: rawNodes.map((node, index) => ({
      id: node?.id || `planner_node_${index + 1}`,
      kind: ["source", "distro", "group"].includes(node?.kind) ? node.kind : "group",
      refId: String(node?.refId || ""),
      x: clamp(numericValue(node?.x), 16, 5000),
      y: clamp(numericValue(node?.y), 16, 5000)
    })),
    links: rawLinks.map((link, index) => ({
      id: link?.id || `planner_link_${index + 1}`,
      fromNodeId: String(link?.fromNodeId || ""),
      toNodeId: String(link?.toNodeId || ""),
      phaseIndex: Number.isInteger(link?.phaseIndex) ? clamp(link.phaseIndex, 0, 2) : null
    }))
  };
}

function projectGroups() {
  return Array.from(elements.groupList.querySelectorAll(".kit-card")).map((card, index) => {
    const name = card.querySelector(".group-name").value.trim() || `Kit group ${index + 1}`;
    const selectedSupply = card.querySelector(".group-supply-select")?.value || "";
    const supplyCount = Math.max(numericValue(card.querySelector(".group-supply-count-select")?.value || 1), 1);
    const items = Array.from(card.querySelectorAll(".kit-items .kit-item")).map((row) => ({
      item: row.querySelector(".input-item").value.trim(),
      qty: numericValue(row.querySelector(".input-qty").value),
      watts: numericValue(row.querySelector(".input-watts").value),
      demandPercent: numericValue(row.querySelector(".input-demand").value)
    }));
    return {
      card,
      id: card.dataset.groupId || createGroupId(),
      name,
      selectedSupply,
      supplyCount,
      items
    };
  });
}

function projectDistros() {
  return Array.from(elements.distroList?.querySelectorAll(".distro-card") || []).map((card, index) => {
    const distro = card._distroData || {};
    const inputSupply = distro.inputSupply || "";
    const outputs = Array.isArray(distro.outputs) ? distro.outputs.map(normalizeDistroOutput) : [];
    return {
      card,
      id: card.dataset.distroId || `distro_${index + 1}`,
      inputSupply,
      imageUrl: distro.imageUrl || "",
      outputs,
      name: buildDistroName(inputSupply, outputs)
    };
  });
}

function plannerGroupSnapshot() {
  return projectGroups().map(({ id, name, items, selectedSupply, supplyCount }) => ({
    id,
    name,
    items,
    selectedSupply,
    supplyCount,
    summary: groupSummary({ items }, activePowerFactor())
  }));
}

function plannerGroupFeedName(group) {
  const supplies = singlePhaseSupplies();
  const chosen = supplies.find((supply) => supply.name === group.selectedSupply);
  if (chosen) return chosen.name;
  const suggested = suggestSinglePhaseSupply(group.summary, supplies, activePowerFactor());
  return suggested?.name || "Unassigned";
}

function plannerGroupSupplyLabel(group) {
  const feedName = plannerGroupFeedName(group);
  const count = Math.max(numericValue(group.supplyCount ?? 1), 1);
  if (!feedName || feedName === "Unassigned") return "Unassigned";
  return count > 1 ? `${feedName} x${count}` : feedName;
}

function plannerDistroSnapshot() {
  return projectDistros().map(({ id, name, inputSupply, imageUrl, outputs }) => ({
    id,
    name,
    inputSupply,
    imageUrl,
    outputs
  }));
}

function plannerCatalog() {
  const sources = allSupplyCatalog().map((supply) => ({
    id: supply.name,
    kind: "source",
    label: supply.name,
    detail: `${formatVolts(supply.voltage)} · ${formatAmps(supply.amps)}`,
    supply
  }));
  const distros = plannerDistroSnapshot().map((distro) => ({
    ...distro,
    kind: "distro",
    label: distro.name,
    detail: `${distroInputSummary(distro.inputSupply)} · ${distroOutputCount(distro.outputs)} outputs`
  }));
  const groups = plannerGroupSnapshot().map((group) => ({
    ...group,
    kind: "group",
    label: group.name,
    supplyFeedName: plannerGroupFeedName(group),
    supplyLabel: plannerGroupSupplyLabel(group),
    detail: `${plannerGroupSupplyLabel(group)} · ${formatKw(group.summary.kw)} · ${group.items.length} item${group.items.length === 1 ? "" : "s"}`
  }));

  return {
    sources,
    distros,
    groups,
    byKind: {
      source: new Map(sources.map((item) => [item.id, item])),
      distro: new Map(distros.map((item) => [item.id, item])),
      group: new Map(groups.map((item) => [item.id, item]))
    }
  };
}

function plannerEntity(node, catalog = plannerCatalog()) {
  return catalog.byKind[node.kind]?.get(node.refId) || null;
}

function plannerNodeLabel(node, catalog = plannerCatalog()) {
  const entity = plannerEntity(node, catalog);
  return entity?.label || node.refId || "Untitled";
}

function plannerNodeDetail(node, catalog = plannerCatalog()) {
  const entity = plannerEntity(node, catalog);
  return entity?.detail || "";
}

function plannerSupplyByName(name) {
  return allSupplyCatalog().find((supply) => supply.name === name) || null;
}

function plannerNodeInputSupply(node, catalog = plannerCatalog()) {
  const entity = plannerEntity(node, catalog);
  if (!entity) return null;
  if (node.kind === "source") return entity.supply || null;
  if (node.kind === "distro") return plannerSupplyByName(entity.inputSupply);
  return null;
}

function plannerNodeRequiredSupplyName(node, catalog = plannerCatalog()) {
  const entity = plannerEntity(node, catalog);
  if (!entity) return "";
  if (node.kind === "distro") return String(entity.inputSupply || "").trim();
  if (node.kind === "group") return String(entity.supplyFeedName || "").trim();
  return "";
}

function plannerNodeRequiredOutputCount(node, catalog = plannerCatalog()) {
  const entity = plannerEntity(node, catalog);
  if (!entity) return 1;
  if (node.kind === "group") {
    return Math.max(numericValue(entity.supplyCount ?? 1), 1);
  }
  return 1;
}

function plannerNodeAvailableOutputCount(node, supplyName, catalog = plannerCatalog()) {
  if (!node || !supplyName) return 0;
  if (node.kind === "source") {
    return plannerNodeInputSupply(node, catalog)?.name === supplyName ? 1 : 0;
  }
  if (node.kind !== "distro") return 0;
  const entity = plannerEntity(node, catalog);
  return (entity?.outputs || []).reduce((sum, output) => {
    return output?.supply === supplyName ? sum + Math.max(numericValue(output.qty), 0) : sum;
  }, 0);
}

function plannerNodeUsedOutputCount(node, supplyName, catalog = plannerCatalog(), excludingToNodeId = "") {
  if (!node || !supplyName) return 0;
  return powerPlanState.links.reduce((sum, link) => {
    if (link.fromNodeId !== node.id || link.toNodeId === excludingToNodeId) return sum;
    const childNode = powerPlanState.nodes.find((item) => item.id === link.toNodeId);
    return plannerNodeRequiredSupplyName(childNode, catalog) === supplyName
      ? sum + plannerNodeRequiredOutputCount(childNode, catalog)
      : sum;
  }, 0);
}

function plannerLinkFeedCount(link, catalog = plannerCatalog()) {
  const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
  if (!toNode) return 1;
  return Math.max(plannerNodeRequiredOutputCount(toNode, catalog), 1);
}

function plannerNodeTreeLoads(catalog = plannerCatalog()) {
  const outgoing = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  const nodeMap = new Map(powerPlanState.nodes.map((node) => [node.id, node]));
  const memo = new Map();
  const visiting = new Set();

  powerPlanState.links.forEach((link) => {
    if (outgoing.has(link.fromNodeId)) {
      outgoing.get(link.fromNodeId).push(link.toNodeId);
    }
  });

  function computeNodeLoad(nodeId) {
    if (memo.has(nodeId)) return memo.get(nodeId);
    if (visiting.has(nodeId)) return 0;

    visiting.add(nodeId);
    const node = nodeMap.get(nodeId);
    let totalKw = 0;

    if (node?.kind === "group") {
      totalKw = plannerEntity(node, catalog)?.summary?.kw || 0;
    } else {
      totalKw = (outgoing.get(nodeId) || []).reduce((sum, childId) => sum + computeNodeLoad(childId), 0);
    }

    visiting.delete(nodeId);
    memo.set(nodeId, totalKw);
    return totalKw;
  }

  powerPlanState.nodes.forEach((node) => {
    computeNodeLoad(node.id);
  });

  return memo;
}

function plannerNodeRollups(catalog = plannerCatalog(), phaseAssignments = plannerPhaseAssignments(catalog)) {
  const outgoing = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  const linkMap = new Map(powerPlanState.links.map((link) => [`${link.fromNodeId}:${link.toNodeId}`, link]));
  powerPlanState.links.forEach((link) => {
    if (outgoing.has(link.fromNodeId)) {
      outgoing.get(link.fromNodeId).push(link.toNodeId);
    }
  });

  const nodeMap = new Map(powerPlanState.nodes.map((node) => [node.id, node]));
  const memo = new Map();
  const visiting = new Set();

  function computeNodeKw(nodeId) {
    if (memo.has(nodeId)) return memo.get(nodeId);
    if (visiting.has(nodeId)) {
      return {
        totalKw: 0,
        phaseKw: null,
        usedOutputs: 0,
        totalOutputs: 0
      };
    }

    visiting.add(nodeId);
    const node = nodeMap.get(nodeId);
    let result = {
      totalKw: 0,
      phaseKw: null,
      usedOutputs: 0,
      totalOutputs: 0
    };

    if (node) {
      const entity = plannerEntity(node, catalog);
      if (node.kind === "group") {
        result.totalKw = entity?.summary?.kw || 0;
      } else {
        const childIds = outgoing.get(nodeId) || [];
        const inputSupply = plannerNodeInputSupply(node, catalog);
        const isThreePhase = inputSupply?.phase === "three";
        const phaseKw = isThreePhase ? [0, 0, 0] : null;
        let singlePhaseChildIndex = 0;
        let totalKw = 0;

        childIds.forEach((childId) => {
          const childRollup = computeNodeKw(childId);
          const childLink = linkMap.get(`${nodeId}:${childId}`);
          const childNode = nodeMap.get(childId);
          totalKw += childRollup.totalKw;

          if (!phaseKw) return;

          if (Array.isArray(childRollup.phaseKw)) {
            childRollup.phaseKw.forEach((value, index) => {
              phaseKw[index] += value;
            });
            return;
          }

          const resolvedPhaseIndex = childLink ? phaseAssignments.linkPhase.get(childLink.id) : null;
          const phaseIndex = Number.isInteger(resolvedPhaseIndex) ? clamp(resolvedPhaseIndex, 0, 2) : (singlePhaseChildIndex % 3);
          const feedCount = childNode?.kind === "group"
            ? Math.max(plannerNodeRequiredOutputCount(childNode, catalog), 1)
            : 1;
          if (feedCount > 1) {
            const perFeedKw = childRollup.totalKw / feedCount;
            for (let feedIndex = 0; feedIndex < feedCount; feedIndex += 1) {
              const targetPhaseIndex = (phaseIndex + feedIndex) % 3;
              phaseKw[targetPhaseIndex] += perFeedKw;
            }
          } else {
            phaseKw[phaseIndex] += childRollup.totalKw;
          }
          if (!Number.isInteger(resolvedPhaseIndex)) {
            singlePhaseChildIndex += 1;
          }
        });

        result = {
          totalKw: phaseKw ? phaseKw.reduce((sum, value) => sum + value, 0) : totalKw,
          phaseKw,
          usedOutputs: childIds.reduce((sum, childId) => {
            const childNode = nodeMap.get(childId);
            return sum + (childNode ? plannerNodeRequiredOutputCount(childNode, catalog) : 1);
          }, 0),
          totalOutputs: node.kind === "distro" ? distroOutputCount(entity?.outputs || []) : 0
        };
      }
    }

    visiting.delete(nodeId);
    memo.set(nodeId, result);
    return result;
  }

  powerPlanState.nodes.forEach((node) => {
    computeNodeKw(node.id);
  });

  return memo;
}

function plannerLoadStatus(usagePercent) {
  if (usagePercent > 100) return "danger";
  if (usagePercent > 80) return "warn";
  return "ok";
}

function plannerNodeMetrics(node, rollups, catalog = plannerCatalog()) {
  const rollup = rollups.get(node.id) || {
    totalKw: 0,
    phaseKw: null,
    usedOutputs: 0,
    totalOutputs: 0
  };
  const kw = rollup.totalKw || 0;
  const inputSupply = plannerNodeInputSupply(node, catalog);
  const capacity = inputSupply ? supplyCapacity(inputSupply, activePowerFactor()) : null;
  const capacityKw = capacity?.pfKw || 0;
  const phaseCapacityKw = inputSupply?.phase === "three" ? capacityKw / 3 : 0;
  const phaseKw = Array.isArray(rollup.phaseKw) ? rollup.phaseKw : null;
  const phasePercents = phaseKw
    ? phaseKw.map((value) => phaseCapacityKw > 0 ? (value / phaseCapacityKw) * 100 : 0)
    : [];
  const usagePercent = capacityKw > 0 ? (kw / capacityKw) * 100 : 0;
  const effectiveUsage = Math.max(usagePercent, ...phasePercents, 0);

  return {
    kw,
    inputSupply,
    capacityKw,
    usagePercent,
    phaseKw,
    phaseCapacityKw,
    phasePercents,
    usedOutputs: rollup.usedOutputs,
    totalOutputs: rollup.totalOutputs,
    isThreePhase: inputSupply?.phase === "three",
    status: plannerLoadStatus(effectiveUsage)
  };
}

function plannerLinkAllowed(fromNode, toNode, catalog = plannerCatalog()) {
  if (!fromNode || !toNode || fromNode.id === toNode.id) return false;
  const isSupportedKind = (
    (fromNode.kind === "source" && (toNode.kind === "distro" || toNode.kind === "group"))
    || (fromNode.kind === "distro" && (toNode.kind === "distro" || toNode.kind === "group"))
  );
  if (!isSupportedKind) return false;

  const requiredSupplyName = plannerNodeRequiredSupplyName(toNode, catalog);
  if (!requiredSupplyName || requiredSupplyName === "Unassigned") return false;

  const requiredOutputCount = plannerNodeRequiredOutputCount(toNode, catalog);
  const availableOutputs = plannerNodeAvailableOutputCount(fromNode, requiredSupplyName, catalog);
  if (availableOutputs < requiredOutputCount) return false;

  const usedOutputs = plannerNodeUsedOutputCount(fromNode, requiredSupplyName, catalog, toNode.id);
  return usedOutputs + requiredOutputCount <= availableOutputs;
}

function syncPowerPlanState(catalog = plannerCatalog()) {
  const previous = JSON.stringify(powerPlanState);
  const validNodeIds = new Set();
  powerPlanState.nodes = powerPlanState.nodes.filter((node) => {
    const entity = plannerEntity(node, catalog);
    if (!entity) return false;
    validNodeIds.add(node.id);
    return true;
  });

  powerPlanState.links = powerPlanState.links.filter((link) => {
    const fromNode = powerPlanState.nodes.find((node) => node.id === link.fromNodeId);
    const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
    return validNodeIds.has(link.fromNodeId)
      && validNodeIds.has(link.toNodeId)
      && plannerLinkAllowed(fromNode, toNode, catalog);
  });

  if (!validNodeIds.has(plannerLinkState.fromNodeId)) {
    plannerLinkState.fromNodeId = null;
  }

  return previous !== JSON.stringify(powerPlanState);
}

function persistablePowerPlanState() {
  syncPowerPlanState();
  return {
    nodes: powerPlanState.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      refId: node.refId,
      x: Math.round(node.x),
      y: Math.round(node.y)
    })),
    links: powerPlanState.links.map((link) => ({
      id: link.id,
      fromNodeId: link.fromNodeId,
      toNodeId: link.toNodeId,
      phaseIndex: Number.isInteger(link.phaseIndex) ? link.phaseIndex : null
    }))
  };
}

function updatePlannerLinkStatus(message = "") {
  if (message) {
    showStatus(`<strong>PowerPlan:</strong> ${message}`);
  }
}

function plannerPaletteButtonMarkup(item, kind, options = {}) {
  const { isUsed = false } = options;
  return `
    <button
      class="planner-palette-item planner-palette-item--${kind}${isUsed ? " planner-palette-item--used" : ""}"
      type="button"
      draggable="true"
      data-planner-palette="true"
      data-kind="${kind}"
      data-ref-id="${item.id}">
      <span class="planner-palette-item__title">${item.label}</span>
      <span class="planner-palette-item__detail">${item.detail}</span>
    </button>
  `;
}

function renderPowerPlanPalette(catalog = plannerCatalog()) {
  if (elements.plannerSourceToolbar) {
    elements.plannerSourceToolbar.innerHTML = catalog.sources.map((item) => plannerPaletteButtonMarkup(item, "source")).join("");
  }
  if (elements.plannerDistroList) {
    elements.plannerDistroList.innerHTML = catalog.distros.length
      ? catalog.distros.map((item) => plannerPaletteButtonMarkup(item, "distro")).join("")
      : `<p class="planner-empty">Add a distro in the Distro tab to place it here.</p>`;
  }
  if (elements.plannerGroupList) {
    if (!catalog.groups.length) {
      elements.plannerGroupList.innerHTML = `<p class="planner-empty">Add a kit group in Load groups to route it here.</p>`;
      return;
    }

    const usedGroupIds = new Set(
      powerPlanState.nodes
        .filter((node) => node.kind === "group")
        .map((node) => node.refId)
    );

    const groupedMarkup = Array.from(
      catalog.groups.reduce((map, item) => {
        const bucket = item.supplyLabel || "Unassigned";
        if (!map.has(bucket)) map.set(bucket, []);
        map.get(bucket).push(item);
        return map;
      }, new Map()).entries()
    )
      .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))
      .map(([supply, items]) => `
        <section class="planner-group-bucket">
          <header class="planner-group-bucket__header">${supply}</header>
          <div class="planner-group-bucket__items">
            ${items.map((item) => plannerPaletteButtonMarkup(item, "group", { isUsed: usedGroupIds.has(item.id) })).join("")}
          </div>
        </section>
      `)
      .join("");

    elements.plannerGroupList.innerHTML = groupedMarkup;
  }
}

function plannerCanvasPoint(event) {
  const rect = elements.plannerCanvas.getBoundingClientRect();
  return {
    x: clamp(event.clientX - rect.left + elements.plannerCanvas.scrollLeft, 24, Math.max(rect.width - 24, 24) + elements.plannerCanvas.scrollLeft),
    y: clamp(event.clientY - rect.top + elements.plannerCanvas.scrollTop, 24, Math.max(rect.height - 24, 24) + elements.plannerCanvas.scrollTop)
  };
}

function addPlannerNode(kind, refId, x, y) {
  powerPlanState.nodes.push({
    id: createPlannerNodeId(),
    kind,
    refId,
    x: clamp(x, 16, 2400),
    y: clamp(y, 16, 2400)
  });
  renderPowerPlan();
  persistDraftProject();
}

function removePlannerNode(nodeId) {
  powerPlanState.nodes = powerPlanState.nodes.filter((node) => node.id !== nodeId);
  powerPlanState.links = powerPlanState.links.filter((link) => link.fromNodeId !== nodeId && link.toNodeId !== nodeId);
  if (plannerLinkState.fromNodeId === nodeId) {
    plannerLinkState.fromNodeId = null;
  }
  renderPowerPlan();
  persistDraftProject();
}

function disconnectPlannerNode(nodeId) {
  powerPlanState.links = powerPlanState.links.filter((link) => link.toNodeId !== nodeId);
  plannerHoveredLinkId = null;
  renderPowerPlan();
  persistDraftProject();
}

function createPlannerLink(fromNodeId, toNodeId) {
  const catalog = plannerCatalog();
  const fromNode = powerPlanState.nodes.find((node) => node.id === fromNodeId);
  const toNode = powerPlanState.nodes.find((node) => node.id === toNodeId);
  if (!plannerLinkAllowed(fromNode, toNode, catalog)) {
    const requiredSupplyName = plannerNodeRequiredSupplyName(toNode, catalog);
    updatePlannerLinkStatus(requiredSupplyName
      ? `That node needs a ${requiredSupplyName} output and the selected parent does not have one free.`
      : "That route is not supported yet. Link source to distro or group, then chain distros through to other distros or groups.");
    return;
  }
  const exists = powerPlanState.links.some((link) => link.fromNodeId === fromNodeId && link.toNodeId === toNodeId);
  if (!exists) {
    powerPlanState.links.push({
      id: createPlannerLinkId(),
      fromNodeId,
      toNodeId,
      phaseIndex: null
    });
  }
  plannerLinkState.fromNodeId = null;
  renderPowerPlan();
  persistDraftProject();
}

function setPlannerLinkPhase(linkId, phaseIndex) {
  const link = powerPlanState.links.find((item) => item.id === linkId);
  if (!link) return;
  link.phaseIndex = clamp(phaseIndex, 0, 2);
  renderPowerPlan();
  persistDraftProject();
}

function cyclePlannerLinkPhase(linkId, catalog = plannerCatalog()) {
  const link = powerPlanState.links.find((item) => item.id === linkId);
  if (!link) return;
  const currentPhase = plannerPhaseAssignments(catalog).linkPhase.get(linkId);
  link.phaseIndex = Number.isInteger(currentPhase) ? ((currentPhase + 1) % 3) : 0;
  renderPowerPlan();
  persistDraftProject();
}

function plannerBalanceScore(catalog = plannerCatalog()) {
  const phaseAssignments = plannerPhaseAssignments(catalog);
  const rollups = plannerNodeRollups(catalog, phaseAssignments);

  return powerPlanState.nodes.reduce((score, node) => {
    const metrics = plannerNodeMetrics(node, rollups, catalog);
    if (!metrics.isThreePhase || !Array.isArray(metrics.phaseKw)) return score;

    const maxPhase = Math.max(...metrics.phaseKw, 0);
    const minPhase = Math.min(...metrics.phaseKw, 0);
    const imbalance = maxPhase - minPhase;
    const overloadPenalty = metrics.phasePercents.reduce((sum, percent) => {
      return sum + Math.max(percent - 100, 0) * 25 + Math.max(percent - 80, 0) * 5;
    }, 0);
    const weight = node.kind === "source" ? 1000 : 50;
    return score + (imbalance * weight) + (overloadPenalty * weight);
  }, 0);
}

function smartBalancePowerPlan() {
  const catalog = plannerCatalog();
  syncPowerPlanState(catalog);
  const treeLoads = plannerNodeTreeLoads(catalog);
  const adjustableLinks = powerPlanState.links
    .map((link) => {
      const fromNode = powerPlanState.nodes.find((node) => node.id === link.fromNodeId);
      const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
      const fromSupply = fromNode ? plannerNodeInputSupply(fromNode, catalog) : null;
      const requiredSupply = toNode ? plannerNodeRequiredSupplyName(toNode, catalog) : "";
      return {
        link,
        fromNode,
        toNode,
        isAdjustable: fromSupply?.phase === "three" && requiredSupply && requiredSupply !== "Unassigned" && plannerNodeRequiredSupplyName(toNode, catalog) !== ""
          && plannerNodeInputSupply(toNode, catalog)?.phase !== "three",
        loadKw: toNode ? (treeLoads.get(toNode.id) || 0) : 0
      };
    })
    .filter((entry) => entry.isAdjustable)
    .sort((left, right) => right.loadKw - left.loadKw);

  adjustableLinks.forEach(({ link }) => {
    link.phaseIndex = null;
  });

  for (let pass = 0; pass < 3; pass += 1) {
    adjustableLinks.forEach(({ link }) => {
      let bestPhase = 0;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let phaseIndex = 0; phaseIndex < 3; phaseIndex += 1) {
        link.phaseIndex = phaseIndex;
        const score = plannerBalanceScore(catalog);
        if (score < bestScore) {
          bestScore = score;
          bestPhase = phaseIndex;
        }
      }

      link.phaseIndex = bestPhase;
    });
  }

  renderPowerPlan();
  persistDraftProject();
  showStatus("<strong>PowerPlan:</strong> Smart Balance updated the phase assignments with source balance as the top priority.");
}

function plannerNodeDescendantIds(nodeId) {
  const visited = new Set();
  const stack = [nodeId];

  while (stack.length) {
    const currentId = stack.pop();
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    powerPlanState.links
      .filter((link) => link.fromNodeId === currentId)
      .forEach((link) => stack.push(link.toNodeId));
  }

  return Array.from(visited);
}

function plannerLinkGeometry(link) {
  const fromEl = elements.plannerNodesLayer?.querySelector(`[data-node-id="${link.fromNodeId}"]`);
  const toEl = elements.plannerNodesLayer?.querySelector(`[data-node-id="${link.toNodeId}"]`);
  if (!fromEl || !toEl) return null;

  const fromX = fromEl.offsetLeft + fromEl.offsetWidth / 2;
  const fromY = fromEl.offsetTop + fromEl.offsetHeight / 2;
  const toX = toEl.offsetLeft + toEl.offsetWidth / 2;
  const toY = toEl.offsetTop + toEl.offsetHeight / 2;
  const curve = Math.max(Math.abs(toX - fromX) * 0.35, 42);

  return {
    fromX,
    fromY,
    toX,
    toY,
    midX: (fromX + toX) / 2,
    midY: (fromY + toY) / 2,
    curve,
    deltaX: toX - fromX,
    deltaY: toY - fromY
  };
}

function plannerPhasePresentation(phaseIndex) {
  const phases = [
    { chip: "P1", className: "phase-1", stroke: "#111111" },
    { chip: "P2", className: "phase-2", stroke: "#5c3b1d" },
    { chip: "P3", className: "phase-3", stroke: "#7a7a7a" }
  ];
  return Number.isInteger(phaseIndex) ? phases[clamp(phaseIndex, 0, 2)] : null;
}

function plannerPhaseAssignments(catalog = plannerCatalog()) {
  const nodeMap = new Map(powerPlanState.nodes.map((node) => [node.id, node]));
  const outgoingLinks = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  const incomingLinks = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  const treeLoads = plannerNodeTreeLoads(catalog);

  powerPlanState.links.forEach((link) => {
    if (outgoingLinks.has(link.fromNodeId)) outgoingLinks.get(link.fromNodeId).push(link);
    if (incomingLinks.has(link.toNodeId)) incomingLinks.get(link.toNodeId).push(link);
  });

  const resolvedLinkPhase = new Map();
  const resolvedNodePhase = new Map();
  const queue = powerPlanState.nodes
    .filter((node) => (incomingLinks.get(node.id) || []).length === 0)
    .map((node) => node.id);

  while (queue.length) {
    const nodeId = queue.shift();
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    const nodeSupply = plannerNodeInputSupply(node, catalog);
    const inheritedPhaseIndex = resolvedNodePhase.get(nodeId);
    const outgoing = outgoingLinks.get(nodeId) || [];
    const phaseLoads = [0, 0, 0];

    if (nodeSupply?.phase === "three") {
      outgoing.forEach((link) => {
        const childNode = nodeMap.get(link.toNodeId);
        const childSupply = childNode ? plannerNodeInputSupply(childNode, catalog) : null;
        if (!childNode || childSupply?.phase === "three" || !Number.isInteger(link.phaseIndex)) return;
        phaseLoads[clamp(link.phaseIndex, 0, 2)] += treeLoads.get(childNode.id) || 0;
      });

      outgoing
        .map((link) => {
          const childNode = nodeMap.get(link.toNodeId);
          const childSupply = childNode ? plannerNodeInputSupply(childNode, catalog) : null;
          return {
            link,
            childNode,
            childSupply,
            loadKw: childNode ? (treeLoads.get(childNode.id) || 0) : 0
          };
        })
        .filter(({ link, childNode, childSupply }) => childNode && childSupply?.phase !== "three" && !Number.isInteger(link.phaseIndex))
        .sort((left, right) => right.loadKw - left.loadKw)
        .forEach(({ link, childNode, loadKw }) => {
          let targetPhaseIndex = 0;
          for (let index = 1; index < 3; index += 1) {
            if (phaseLoads[index] < phaseLoads[targetPhaseIndex]) {
              targetPhaseIndex = index;
            }
          }
          resolvedLinkPhase.set(link.id, targetPhaseIndex);
          resolvedNodePhase.set(childNode.id, targetPhaseIndex);
          phaseLoads[targetPhaseIndex] += loadKw;
        });
    }

    outgoing.forEach((link) => {
      const childNode = nodeMap.get(link.toNodeId);
      if (!childNode) return;
      const childSupply = plannerNodeInputSupply(childNode, catalog);
      let phaseIndex = null;

      if (nodeSupply?.phase === "three" && childSupply?.phase === "three") {
        phaseIndex = Number.isInteger(inheritedPhaseIndex) ? inheritedPhaseIndex : null;
      } else if (nodeSupply?.phase === "three" && childSupply?.phase !== "three") {
        phaseIndex = resolvedLinkPhase.get(link.id);
        if (!Number.isInteger(phaseIndex) && Number.isInteger(link.phaseIndex)) {
          phaseIndex = clamp(link.phaseIndex, 0, 2);
        }
      } else if (Number.isInteger(inheritedPhaseIndex) && childSupply?.phase !== "three") {
        phaseIndex = inheritedPhaseIndex;
      }

      resolvedLinkPhase.set(link.id, phaseIndex);

      if (Number.isInteger(phaseIndex)) {
        resolvedNodePhase.set(childNode.id, phaseIndex);
      }

      queue.push(childNode.id);
    });
  }

  return {
    linkPhase: resolvedLinkPhase,
    nodePhase: resolvedNodePhase
  };
}

function renderPlannerLinks(catalog = plannerCatalog(), rollups = plannerNodeRollups(catalog), phaseAssignments = plannerPhaseAssignments(catalog)) {
  if (!elements.plannerCanvasSurface || !elements.plannerCanvas) return;
  const width = Math.max(elements.plannerCanvas.scrollWidth, elements.plannerCanvas.clientWidth);
  const height = Math.max(elements.plannerCanvas.scrollHeight, elements.plannerCanvas.clientHeight);
  const dpr = window.devicePixelRatio || 1;
  const canvas = elements.plannerCanvasSurface;
  const context = canvas.getContext("2d");
  if (!context) return;

  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  context.lineWidth = 3;
  context.lineCap = "round";

  function laneOffsetPoints(geometry, laneIndex, laneCount) {
    if (laneCount <= 1) {
      return {
        fromX: geometry.fromX,
        fromY: geometry.fromY,
        toX: geometry.toX,
        toY: geometry.toY
      };
    }

    const laneSpacing = 8;
    const normalLength = Math.hypot(geometry.deltaX, geometry.deltaY) || 1;
    const normalX = -(geometry.deltaY / normalLength);
    const normalY = geometry.deltaX / normalLength;
    const offset = (laneIndex - ((laneCount - 1) / 2)) * laneSpacing;
    return {
      fromX: geometry.fromX + normalX * offset,
      fromY: geometry.fromY + normalY * offset,
      toX: geometry.toX + normalX * offset,
      toY: geometry.toY + normalY * offset
    };
  }

  powerPlanState.links.forEach((link) => {
    const geometry = plannerLinkGeometry(link);
    if (!geometry) return;
    const phase = plannerPhasePresentation(phaseAssignments.linkPhase.get(link.id));
    const feedCount = plannerLinkFeedCount(link, catalog);

    for (let laneIndex = 0; laneIndex < feedCount; laneIndex += 1) {
      const lane = laneOffsetPoints(geometry, laneIndex, feedCount);
      context.beginPath();
      context.strokeStyle = phase?.stroke || "#0a0a0a";
      context.moveTo(lane.fromX, lane.fromY);
      context.bezierCurveTo(lane.fromX + geometry.curve, lane.fromY, lane.toX - geometry.curve, lane.toY, lane.toX, lane.toY);
      context.stroke();
    }
  });

  if (!elements.plannerLinkLayer) return;

  elements.plannerLinkLayer.innerHTML = powerPlanState.links.map((link) => {
    const geometry = plannerLinkGeometry(link);
    if (!geometry) return "";
    const fromNode = powerPlanState.nodes.find((node) => node.id === link.fromNodeId);
    const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
    const fromMetrics = fromNode ? plannerNodeMetrics(fromNode, rollups, catalog) : null;
    const toMetrics = toNode ? plannerNodeMetrics(toNode, rollups, catalog) : null;
    const showPhasePicker = Boolean(fromMetrics?.isThreePhase && !toMetrics?.isThreePhase);
    const phaseIndex = phaseAssignments.linkPhase.get(link.id);
    const phasePresentation = plannerPhasePresentation(phaseIndex);

    return `
      <div
        class="planner-link-hotspot${plannerHoveredLinkId === link.id ? " is-hovered" : ""}${showPhasePicker ? " planner-link-hotspot--selectable" : ""}${Number.isInteger(phaseIndex) ? ` planner-link-hotspot--${phasePresentation?.className}` : ""}"
        data-link-id="${link.id}"
        style="left:${geometry.midX}px; top:${geometry.midY}px;">
        ${showPhasePicker ? `
          <button
            class="planner-link-phase-current${phasePresentation ? ` planner-link-phase-current--${phasePresentation.className}` : ""}"
            type="button"
            data-action="cycle-phase"
            data-link-id="${link.id}"
            aria-label="Current phase${Number.isInteger(phaseIndex) ? ` ${phaseIndex + 1}` : ""} for connection. Click to change phase.">
            ${phasePresentation?.chip || "P?"}
          </button>
        ` : ""}
      </div>
    `;
  }).join("");
}

function renderPowerPlan() {
  const catalog = plannerCatalog();
  syncPowerPlanState(catalog);
  renderPowerPlanPalette(catalog);
  const phaseAssignments = plannerPhaseAssignments(catalog);
  const rollups = plannerNodeRollups(catalog, phaseAssignments);
  const phaseLabels = [
    { name: "P1", className: "phase-1" },
    { name: "P2", className: "phase-2" },
    { name: "P3", className: "phase-3" }
  ];

  if (!elements.plannerNodesLayer) return;

  elements.plannerNodesLayer.innerHTML = powerPlanState.nodes.map((node) => {
    const selected = plannerLinkState.fromNodeId === node.id;
    const metrics = plannerNodeMetrics(node, rollups, catalog);
    const phasePresentation = plannerPhasePresentation(phaseAssignments.nodePhase.get(node.id));
    const entity = plannerEntity(node, catalog);
    const showMetrics = node.kind === "source" || node.kind === "distro";
    const showGroupKw = node.kind === "group";
    const showRouteButton = node.kind !== "group";
    const showGroupChrome = node.kind !== "group";
    const showDetail = node.kind === "source";
    const groupSupplyLabel = node.kind === "group" ? String(entity?.supplyLabel || "") : "";
    const singlePhaseTally = node.kind === "distro" && !metrics.isThreePhase && metrics.totalOutputs > 0
      ? `${metrics.usedOutputs}/${metrics.totalOutputs} outputs used`
      : "";
    return `
      <article
        class="planner-node planner-node--${node.kind}${selected ? " is-routing" : ""}${showMetrics ? ` planner-node--${metrics.status}` : ""}${phasePresentation ? ` planner-node--phase planner-node--${phasePresentation.className}` : ""}"
        data-node-id="${node.id}"
        style="left:${node.x}px; top:${node.y}px;">
        <div class="planner-node__chrome">
          ${showGroupChrome ? `
            <span class="planner-node__kind">
              ${node.kind}
              ${phasePresentation ? `<span class="planner-node__phase-chip planner-node__phase-chip--${phasePresentation.className}">${phasePresentation.chip}</span>` : ""}
            </span>
          ` : `<span></span>`}
          <div class="planner-node__actions">
            ${showRouteButton ? `
              <button class="icon-button planner-node__route" type="button" data-action="route" aria-label="Route ${plannerNodeLabel(node, catalog)}">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M7 17h10"></path>
                  <path d="m13 13 4 4-4 4"></path>
                  <path d="M7 7h10"></path>
                  <path d="m13 3 4 4-4 4"></path>
                </svg>
              </button>
            ` : ""}
            ${node.kind === "group" ? `
              <button class="icon-button planner-node__disconnect" type="button" data-action="disconnect" aria-label="Remove link from ${plannerNodeLabel(node, catalog)}">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M10 13a5 5 0 0 1 0-7l1.5-1.5a5 5 0 0 1 7 7L17 13"></path>
                  <path d="M14 11a5 5 0 0 1 0 7L12.5 19.5a5 5 0 0 1-7-7L7 11"></path>
                  <path d="M8 16 16 8"></path>
                </svg>
              </button>
            ` : ""}
            <button class="icon-button planner-node__remove" type="button" data-action="remove" aria-label="Remove ${plannerNodeLabel(node, catalog)}">
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M18 6 6 18"></path>
                <path d="m6 6 12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        <strong class="planner-node__title">${plannerNodeLabel(node, catalog)}</strong>
        ${showDetail ? `<p class="planner-node__detail">${plannerNodeDetail(node, catalog)}</p>` : ""}
        ${node.kind === "group" && groupSupplyLabel ? `<p class="planner-node__detail planner-node__detail--group">${groupSupplyLabel}</p>` : ""}
        ${showMetrics ? `
          <div class="planner-node__metrics planner-node__metrics--${metrics.status}">
            <span class="planner-node__metric-label">Tree draw</span>
            <strong class="planner-node__metric-value mono">${formatKw(metrics.kw)}</strong>
            ${metrics.isThreePhase ? `
              <div class="planner-node__phase-list">
                ${phaseLabels.map((phase, index) => `
                  <div class="planner-node__phase planner-node__phase--${phase.className}">
                    <span class="planner-node__phase-dot" aria-hidden="true"></span>
                    <span class="planner-node__phase-name">${phase.name}</span>
                    <span class="planner-node__phase-value mono">${formatKw(metrics.phaseKw?.[index] || 0)} ${formatNumber(metrics.phasePercents?.[index] || 0, 0)}%</span>
                  </div>
                `).join("")}
              </div>
            ` : `
              ${singlePhaseTally ? `<span class="planner-node__metric-sub">${singlePhaseTally}</span>` : ""}
              <span class="planner-node__metric-sub">${metrics.inputSupply ? `${formatKw(metrics.capacityKw)} max · ${formatNumber(metrics.usagePercent, 0)}% used` : "No input supply selected"}</span>
            `}
          </div>
        ` : ""}
        ${showGroupKw ? `
          <div class="planner-node__metrics planner-node__metrics--group">
            <strong class="planner-node__metric-value mono">${formatKw(metrics.kw)}</strong>
          </div>
        ` : ""}
      </article>
    `;
  }).join("");

  elements.plannerCanvas.classList.toggle("has-nodes", powerPlanState.nodes.length > 0);
  updatePlannerLinkStatus();
  renderPlannerLinks(catalog, rollups, phaseAssignments);
  renderPowerPlanExport(catalog, rollups, phaseAssignments);
}

function plannerPhaseShortLabel(phaseIndex) {
  return `P${clamp(Number(phaseIndex) + 1, 1, 3)}`;
}

function plannerExportNodeColumns(catalog = plannerCatalog()) {
  const nodeMap = new Map(powerPlanState.nodes.map((node) => [node.id, node]));
  const incoming = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  const memo = new Map();
  const visiting = new Set();

  powerPlanState.links.forEach((link) => {
    if (incoming.has(link.toNodeId)) incoming.get(link.toNodeId).push(link.fromNodeId);
  });

  function fallbackDepth(node) {
    if (!node) return 0;
    if (node.kind === "source") return 0;
    if (node.kind === "distro") return 1;
    return 2;
  }

  function computeDepth(nodeId) {
    if (memo.has(nodeId)) return memo.get(nodeId);
    if (visiting.has(nodeId)) return fallbackDepth(nodeMap.get(nodeId));

    visiting.add(nodeId);
    const parentIds = incoming.get(nodeId) || [];
    const depth = parentIds.length
      ? Math.max(...parentIds.map((parentId) => computeDepth(parentId) + 1))
      : fallbackDepth(nodeMap.get(nodeId));
    visiting.delete(nodeId);
    memo.set(nodeId, depth);
    return depth;
  }

  const columns = new Map();
  powerPlanState.nodes.forEach((node) => {
    const depth = computeDepth(node.id);
    if (!columns.has(depth)) columns.set(depth, []);
    columns.get(depth).push(node);
  });

  return Array.from(columns.entries())
    .sort((left, right) => left[0] - right[0])
    .map(([depth, nodes]) => ({
      depth,
      title: depth === 0 ? "Source" : `Stage ${depth + 1}`,
      nodes: nodes.slice().sort((left, right) => {
        if (left.y !== right.y) return left.y - right.y;
        if (left.x !== right.x) return left.x - right.x;
        return plannerNodeLabel(left, catalog).localeCompare(plannerNodeLabel(right, catalog), undefined, { numeric: true });
      })
    }));
}

function plannerExportLinkPhaseSummary(link, catalog = plannerCatalog(), phaseAssignments = plannerPhaseAssignments(catalog)) {
  const fromNode = powerPlanState.nodes.find((node) => node.id === link.fromNodeId);
  const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
  const fromSupply = plannerNodeInputSupply(fromNode, catalog);
  const toSupply = plannerNodeInputSupply(toNode, catalog);
  const feedCount = plannerLinkFeedCount(link, catalog);

  if (fromSupply?.phase !== "three") return "Single phase";
  if (toSupply?.phase === "three") return "3P carry-through";

  const resolvedStart = phaseAssignments.linkPhase.get(link.id);
  const startPhase = Number.isInteger(resolvedStart) ? clamp(resolvedStart, 0, 2) : 0;
  const phases = Array.from({ length: Math.max(feedCount, 1) }, (_, index) => plannerPhaseShortLabel((startPhase + index) % 3));
  return phases.join(", ");
}

function plannerExportDisplayName(node, catalog = plannerCatalog(), exportAliases = new Map()) {
  if (!node) return "";
  const alias = exportAliases.get(node.id);
  const label = plannerNodeLabel(node, catalog);
  if (!alias) return label;
  return alias;
}

function plannerExportLinkLabel(link, catalog = plannerCatalog(), phaseAssignments = plannerPhaseAssignments(catalog), exportAliases = new Map()) {
  const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
  if (!toNode) return "";
  const feedLabel = plannerNodeRequiredSupplyName(toNode, catalog) || "Unassigned";
  const quantity = plannerLinkFeedCount(link, catalog);
  const quantityLabel = quantity > 1 ? ` x${quantity}` : "";
  const phaseLabel = plannerExportLinkPhaseSummary(link, catalog, phaseAssignments);
  const targetKind = toNode.kind === "group" ? "Load" : toNode.kind === "distro" ? "Distro" : "Source";
  return `${targetKind}: ${plannerExportDisplayName(toNode, catalog, exportAliases)} -> ${feedLabel}${quantityLabel}${phaseLabel ? ` -> ${phaseLabel}` : ""}`;
}

function plannerExportNodeCardMarkup(node, options = {}) {
  const {
    catalog = plannerCatalog(),
    rollups = plannerNodeRollups(catalog),
    phaseAssignments = plannerPhaseAssignments(catalog),
    exportAliases = new Map(),
    outgoingLinksByNodeId = new Map(),
    incomingLinksByNodeId = new Map(),
    stageDepth = null,
    treeMode = false,
    showStageTag = true
  } = options;
  const metrics = plannerNodeMetrics(node, rollups, catalog);
  const entity = plannerEntity(node, catalog);
  const phasePresentation = plannerPhasePresentation(phaseAssignments.nodePhase.get(node.id));
  const exportLabel = plannerExportDisplayName(node, catalog, exportAliases);
  const outgoingLinks = (outgoingLinksByNodeId.get(node.id) || [])
    .slice()
    .sort((left, right) => {
      const leftNode = powerPlanState.nodes.find((item) => item.id === left.toNodeId);
      const rightNode = powerPlanState.nodes.find((item) => item.id === right.toNodeId);
      return plannerNodeLabel(leftNode, catalog).localeCompare(plannerNodeLabel(rightNode, catalog), undefined, { numeric: true });
    });
  const incomingLinks = (incomingLinksByNodeId.get(node.id) || [])
    .slice()
    .sort((left, right) => {
      const leftNode = powerPlanState.nodes.find((item) => item.id === left.fromNodeId);
      const rightNode = powerPlanState.nodes.find((item) => item.id === right.fromNodeId);
      return plannerNodeLabel(leftNode, catalog).localeCompare(plannerNodeLabel(rightNode, catalog), undefined, { numeric: true });
    });
  const supplyLabel = node.kind === "source"
    ? plannerNodeInputSupply(node, catalog)?.name || "Unassigned"
    : node.kind === "distro"
      ? String(entity?.inputSupply || "Unassigned")
      : String(entity?.supplyLabel || "Unassigned");
  const outputsLabel = node.kind === "distro"
    ? treeMode
      ? `${metrics.usedOutputs}/${metrics.totalOutputs} out`
      : `${metrics.usedOutputs}/${metrics.totalOutputs} outputs used`
    : node.kind === "group"
      ? `${entity?.items?.length || 0} item${(entity?.items?.length || 0) === 1 ? "" : "s"}`
      : "";
  const singlePhaseMeta = node.kind === "group"
    ? treeMode
      ? ""
      : `<span>${String(entity?.supplyLabel || "Unassigned")}</span>`
    : `<span>${formatKw(metrics.capacityKw)} max</span><span class="mono">${formatNumber(metrics.usagePercent, 0)}% used</span>`;

  return `
    <article class="power-plan-export-card power-plan-export-card--${node.kind}${phasePresentation ? ` power-plan-export-card--${phasePresentation.className}` : ""}${(node.kind === "source" || node.kind === "distro") ? ` power-plan-export-card--${metrics.status}` : ""}${treeMode ? " power-plan-export-card--tree" : ""}">
      ${showStageTag && stageDepth != null ? `<div class="power-plan-export-card__stage-tag">Stage ${stageDepth + 1}</div>` : ""}
      <div class="power-plan-export-card__top">
        <span class="power-plan-export-card__kind">
          ${node.kind}
          ${phasePresentation ? `<span class="planner-node__phase-chip planner-node__phase-chip--${phasePresentation.className}">${phasePresentation.chip}</span>` : ""}
        </span>
        ${node.kind !== "group" ? `<span class="power-plan-export-card__status power-plan-export-card__status--${metrics.status}">${metrics.status}</span>` : ""}
      </div>
      <strong class="power-plan-export-card__title">${exportLabel}</strong>
      <div class="power-plan-export-card__meta">
        <span>${supplyLabel}</span>
        ${outputsLabel ? `<span>${outputsLabel}</span>` : ""}
      </div>
      <div class="power-plan-export-card__draw mono">${formatKw(metrics.kw)}</div>
      ${metrics.isThreePhase ? `
        <div class="power-plan-export-card__phases">
          ${(metrics.phaseKw || [0, 0, 0]).map((value, index) => `
            <div class="power-plan-export-card__phase power-plan-export-card__phase--${index + 1}">
              <span>${plannerPhaseShortLabel(index)}</span>
              <strong class="mono">${formatKw(value)}</strong>
              <span class="mono">${formatNumber(metrics.phasePercents?.[index] || 0, 0)}%</span>
            </div>
          `).join("")}
        </div>
      ` : `
        <div class="power-plan-export-card__meta">
          ${singlePhaseMeta}
        </div>
      `}
      ${incomingLinks.length ? `
        <div class="power-plan-export-card__routes power-plan-export-card__routes--incoming">
          <span class="power-plan-export-card__routes-label">Fed from</span>
          <div class="power-plan-export-card__route-list">
            ${incomingLinks.map((link) => {
              const parentNode = powerPlanState.nodes.find((item) => item.id === link.fromNodeId);
              const phaseLabel = plannerExportLinkPhaseSummary(link, catalog, phaseAssignments);
              const parentKind = parentNode?.kind === "group" ? "Load" : parentNode?.kind === "distro" ? "Distro" : "Source";
              return `
                <div class="power-plan-export-card__route">
                  <strong>${parentKind}: ${plannerExportDisplayName(parentNode, catalog, exportAliases)}</strong>
                  <span>${phaseLabel}</span>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      ` : ""}
      ${outgoingLinks.length ? `
        <div class="power-plan-export-card__routes power-plan-export-card__routes--outgoing">
          <span class="power-plan-export-card__routes-label">Feeds to</span>
          <div class="power-plan-export-card__route-list">
            ${outgoingLinks.map((link) => `
              <div class="power-plan-export-card__route">
                <strong>${plannerExportLinkLabel(link, catalog, phaseAssignments, exportAliases)}</strong>
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}
    </article>
  `;
}

function plannerExportTreeMarkup(rootNodes, options = {}) {
  const {
    childNodeIdsByParent = new Map(),
    stageDepthByNodeId = new Map()
  } = options;

  function renderNode(node) {
    const childIds = childNodeIdsByParent.get(node.id) || [];
    const children = childIds
      .map((childId) => powerPlanState.nodes.find((item) => item.id === childId))
      .filter(Boolean);

    return `
      <div class="power-plan-export-tree__node">
        ${plannerExportNodeCardMarkup(node, {
          ...options,
          stageDepth: stageDepthByNodeId.get(node.id) ?? null,
          treeMode: true,
          showStageTag: false
        })}
        ${children.length ? `
          <div class="power-plan-export-tree__children">
            ${children.map((child, index) => `
              <div class="power-plan-export-tree__child${children.length === 1 ? " power-plan-export-tree__child--only" : ""}">
                <div class="power-plan-export-tree__child-branch${children.length === 1 ? " power-plan-export-tree__child-branch--hidden" : ""}${index === 0 ? " power-plan-export-tree__child-branch--start" : ""}${index === children.length - 1 ? " power-plan-export-tree__child-branch--end" : ""}" aria-hidden="true"></div>
                <div class="power-plan-export-tree__child-line" aria-hidden="true"></div>
                ${renderNode(child)}
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `;
  }

  return `
    <div class="power-plan-export-tree">
      ${rootNodes.map((node) => renderNode(node)).join("")}
    </div>
  `;
}

function renderPowerPlanExport(catalog = plannerCatalog(), rollups = plannerNodeRollups(catalog), phaseAssignments = plannerPhaseAssignments(catalog)) {
  if (!elements.powerPlanExportContent) return;
  if (elements.powerPlanExportRotate) {
    elements.powerPlanExportRotate.textContent = powerPlanExportOrientation === "tree"
      ? "Show stage layout"
      : "Rotate diagram";
  }

  syncPowerPlanState(catalog);
  const columns = plannerExportNodeColumns(catalog);
  const groups = plannerGroupSnapshot();
  const totalGroupKw = groups.reduce((sum, group) => sum + (group.summary?.kw || 0), 0);

  if (!powerPlanState.nodes.length) {
    elements.powerPlanExportContent.innerHTML = `
      <div class="power-plan-export__empty">
        <strong>No PowerPlan yet</strong>
        <p>Build the canvas first, then this tab will flatten it into a clean 2D export layout with stages, connections, and load summaries.</p>
      </div>
    `;
    return;
  }

  const overviewCards = [
    { label: "Sources on plan", value: String(powerPlanState.nodes.filter((node) => node.kind === "source").length) },
    { label: "Distros on plan", value: String(powerPlanState.nodes.filter((node) => node.kind === "distro").length) },
    { label: "Loads on plan", value: String(powerPlanState.nodes.filter((node) => node.kind === "group").length) },
    { label: "Project draw", value: formatKw(totalGroupKw) }
  ];

  const exportAliases = new Map();
  powerPlanState.nodes
    .filter((node) => node.kind === "distro")
    .slice()
    .sort((left, right) => {
      if (left.y !== right.y) return left.y - right.y;
      if (left.x !== right.x) return left.x - right.x;
      return plannerNodeLabel(left, catalog).localeCompare(plannerNodeLabel(right, catalog), undefined, { numeric: true });
    })
    .forEach((node, index) => {
      exportAliases.set(node.id, `Distro ${index + 1}`);
    });

  const outgoingLinksByNodeId = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  const incomingLinksByNodeId = new Map(powerPlanState.nodes.map((node) => [node.id, []]));
  powerPlanState.links.forEach((link) => {
    if (outgoingLinksByNodeId.has(link.fromNodeId)) outgoingLinksByNodeId.get(link.fromNodeId).push(link);
    if (incomingLinksByNodeId.has(link.toNodeId)) incomingLinksByNodeId.get(link.toNodeId).push(link);
  });
  const stageDepthByNodeId = new Map();
  columns.forEach((column) => {
    column.nodes.forEach((node) => {
      stageDepthByNodeId.set(node.id, column.depth);
    });
  });
  const childNodeIdsByParent = new Map(
    powerPlanState.nodes.map((node) => [
      node.id,
      (outgoingLinksByNodeId.get(node.id) || [])
        .slice()
        .sort((left, right) => {
          const leftNode = powerPlanState.nodes.find((item) => item.id === left.toNodeId);
          const rightNode = powerPlanState.nodes.find((item) => item.id === right.toNodeId);
          if ((leftNode?.y || 0) !== (rightNode?.y || 0)) return (leftNode?.y || 0) - (rightNode?.y || 0);
          if ((leftNode?.x || 0) !== (rightNode?.x || 0)) return (leftNode?.x || 0) - (rightNode?.x || 0);
          return plannerNodeLabel(leftNode, catalog).localeCompare(plannerNodeLabel(rightNode, catalog), undefined, { numeric: true });
        })
        .map((link) => link.toNodeId)
    ])
  );

  const lineDiagram = powerPlanExportOrientation === "tree"
    ? plannerExportTreeMarkup(
      powerPlanState.nodes
        .filter((node) => !(incomingLinksByNodeId.get(node.id) || []).length)
        .slice()
        .sort((left, right) => {
          if (left.y !== right.y) return left.y - right.y;
          if (left.x !== right.x) return left.x - right.x;
          return plannerNodeLabel(left, catalog).localeCompare(plannerNodeLabel(right, catalog), undefined, { numeric: true });
        }),
      {
        catalog,
        rollups,
        phaseAssignments,
        exportAliases,
        outgoingLinksByNodeId,
        incomingLinksByNodeId,
        childNodeIdsByParent,
        stageDepthByNodeId
      }
    )
    : columns.map((column) => `
      <section class="power-plan-export__stage">
        <header class="power-plan-export__stage-header">
          <span class="eyebrow">Stage ${column.depth + 1}</span>
          <strong>${column.title}</strong>
        </header>
        <div class="power-plan-export__stage-cards">
          ${column.nodes.map((node) => plannerExportNodeCardMarkup(node, {
            catalog,
            rollups,
            phaseAssignments,
            exportAliases,
            outgoingLinksByNodeId,
            incomingLinksByNodeId,
            stageDepth: null
          })).join("")}
        </div>
      </section>
    `).join("");

  const linkRows = powerPlanState.links.map((link) => {
    const fromNode = powerPlanState.nodes.find((node) => node.id === link.fromNodeId);
    const toNode = powerPlanState.nodes.find((node) => node.id === link.toNodeId);
    if (!fromNode || !toNode) return "";
    const toEntity = plannerEntity(toNode, catalog);
    const feedLabel = plannerNodeRequiredSupplyName(toNode, catalog) || "Unassigned";
    const quantity = plannerLinkFeedCount(link, catalog);
    const childKw = plannerNodeMetrics(toNode, rollups, catalog).kw;
    return `
      <tr>
        <td>${plannerNodeLabel(fromNode, catalog)}</td>
        <td>${plannerNodeLabel(toNode, catalog)}</td>
        <td>${feedLabel}</td>
        <td class="mono">${quantity}</td>
        <td>${plannerExportLinkPhaseSummary(link, catalog, phaseAssignments)}</td>
        <td class="mono">${formatKw(childKw)}</td>
        <td>${toNode.kind === "group" ? String(toEntity?.supplyLabel || "Unassigned") : ""}</td>
      </tr>
    `;
  }).join("");

  const groupRows = groups
    .slice()
    .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    .map((group) => `
      <tr>
        <td>${group.name}</td>
        <td>${plannerGroupSupplyLabel(group)}</td>
        <td class="mono">${Math.max(numericValue(group.supplyCount ?? 1), 1)}</td>
        <td class="mono">${formatKw(group.summary?.kw || 0)}</td>
        <td class="mono">${group.items.length}</td>
      </tr>
    `)
    .join("");

  elements.powerPlanExportContent.innerHTML = `
   

    <section class="power-plan-export__overview no-export">
      ${overviewCards.map((card) => `
        <article class="power-plan-export__overview-card">
          <span>${card.label}</span>
          <strong class="mono">${card.value}</strong>
        </article>
      `).join("")}
    </section>

    <section class="power-plan-export__diagram">
      <div class="power-plan-export__diagram-header">
        <div>
          <p class="eyebrow">Document layout</p>
          <h3>${powerPlanExportOrientation === "tree" ? "Family Tree Diagram" : "Stage Diagram"}</h3>
        </div>
      </div>
      <div class="power-plan-export__stages${powerPlanExportOrientation === "tree" ? " is-tree" : ""}">
        ${lineDiagram}
      </div>
    </section>

    <section class="power-plan-export__schedule no-export">
      <div class="power-plan-export__section-heading">
        <div>
          <p class="eyebrow">Routing</p>
          <h3>Connection Schedule</h3>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table power-plan-export-table">
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col">To</th>
              <th scope="col">Feed</th>
              <th scope="col">Qty</th>
              <th scope="col">Phase</th>
              <th scope="col">Load</th>
              <th scope="col">Supply</th>
            </tr>
          </thead>
          <tbody>${linkRows || `<tr><td colspan="7">No routes yet.</td></tr>`}</tbody>
        </table>
      </div>
    </section>

    <section class="power-plan-export__schedule no-export">
      <div class="power-plan-export__section-heading">
        <div>
          <p class="eyebrow">Loads</p>
          <h3>Load Summary</h3>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table power-plan-export-table">
          <thead>
            <tr>
              <th scope="col">Load group</th>
              <th scope="col">Assigned feed</th>
              <th scope="col">Supplies</th>
              <th scope="col">Draw</th>
              <th scope="col">Items</th>
            </tr>
          </thead>
          <tbody>${groupRows || `<tr><td colspan="5">No load groups yet.</td></tr>`}</tbody>
        </table>
      </div>
    </section>
  `;
}

function supplyCapacity(supply, powerFactor) {
  const multiplier = supply.phase === "three" ? SQRT_THREE : 1;
  const rawKw = (multiplier * supply.voltage * supply.amps) / 1000;
  return {
    rawKw,
    pfKw: rawKw * powerFactor
  };
}

function capabilityCell(value, formatter) {
  return `<span class="mono">${formatter(value)}</span>`;
}

function groupSummaries(groups, powerFactor) {
  return groups
    .map((group) => ({
      name: group.name,
      ...groupSummary(group, powerFactor)
    }))
    .filter((group) => group.kw > 0);
}

function groupSupplyCurrent(summary, supply) {
  const denominator = supply.phase === "three" ? SQRT_THREE * supply.voltage : supply.voltage;
  return denominator > 0 ? (summary.kva * 1000) / denominator : 0;
}

function groupNamePill(group, isMuted = false) {
  return `<span class="group-pill${isMuted ? " group-pill--muted" : ""}" title="${group.name}">${group.name}</span>`;
}

function suggestSinglePhaseSupply(group, supplies, powerFactor) {
  const summary = typeof group.kw === "number"
    ? group
    : groupSummary(group, powerFactor);
  if (!supplies.length) return null;
  return supplies.find((supply) => supplyCapacity(supply, powerFactor).pfKw >= summary.kw) || supplies[supplies.length - 1];
}

function renderGroupSupplySelect(select, group, powerFactor) {
  const supplies = singlePhaseSupplies();
  const current = select.value;
  const suggested = suggestSinglePhaseSupply(group, supplies, powerFactor);
  const options = supplies.map((supply) => `<option value="${supply.name}">${supply.name}</option>`).join("");
  select.innerHTML = `
    ${options}
  `;
  const nextValue = supplies.some((supply) => supply.name === current)
    ? current
    : (suggested?.name || "");
  select.value = nextValue;
}

function supplySummaryMetrics(summary, supply, powerFactor) {
  const capacity = supplyCapacity(supply, powerFactor);
  const supplyCount = Math.max(numericValue(summary.supplyCount ?? 1), 1);
  const totalCapacityKw = capacity.pfKw * supplyCount;
  const usagePercent = totalCapacityKw > 0 ? (summary.kw / totalCapacityKw) * 100 : 0;
  const remainingKw = totalCapacityKw - summary.kw;
  return {
    capacity,
    supplyCount,
    totalCapacityKw,
    usagePercent,
    remainingKw,
    remainingWatts: remainingKw * 1000
  };
}

function nextSinglePhaseSupply(summary, supplies, currentSupply, powerFactor) {
  const currentIndex = supplies.findIndex((supply) => supply.name === currentSupply?.name);
  const nextBySize = supplies.find((supply, index) => index > currentIndex && supplyCapacity(supply, powerFactor).pfKw >= summary.kw);
  if (nextBySize) return nextBySize;
  return supplies.find((supply) => supplyCapacity(supply, powerFactor).pfKw >= summary.kw) || null;
}

function updateGroupSupplyMeta(card, summary, powerFactor) {
  const select = card.querySelector(".group-supply-select");
  const supplyCountSelect = card.querySelector(".group-supply-count-select");
  const infoEl = card.querySelector(".group-supply-info");
  const recommendationEl = card.querySelector(".group-supply-recommendation");
  const infoBox = card.querySelector(".kit-card__supply-info");
  if (!select || !supplyCountSelect || !infoEl || !recommendationEl || !infoBox) return;

  const supplies = singlePhaseSupplies();
  const recommended = suggestSinglePhaseSupply(summary, supplies, powerFactor) || supplies[0] || null;
  const selected = supplies.find((supply) => supply.name === select.value) || recommended;
  if (!selected) return;

  const supplyCount = Math.max(numericValue(supplyCountSelect.value || 1), 1);
  const metrics = supplySummaryMetrics({ ...summary, supplyCount }, selected, powerFactor);
  infoEl.textContent = `${selected.name} x${metrics.supplyCount} · ${formatKw(metrics.totalCapacityKw)} / ${formatNumber(metrics.usagePercent, 0)}%`;
  const selectedIndex = supplies.findIndex((supply) => supply.name === selected.name);
  const recommendedIndex = supplies.findIndex((supply) => supply.name === recommended?.name);
  const splitSupplyIsWithinTolerance = metrics.supplyCount > 1 && metrics.usagePercent <= 90;
  const showRecommendation = recommended
    && selectedIndex >= 0
    && recommendedIndex >= 0
    && selectedIndex < recommendedIndex
    && !splitSupplyIsWithinTolerance;
  recommendationEl.textContent = showRecommendation
    ? `(Rec: ${recommended.amps}A/${recommended.phase === "three" ? "3P" : "1P"})`
    : "";

  card.classList.toggle("kit-card--overloaded", metrics.usagePercent > 100);
  card.classList.toggle("kit-card--warn", metrics.usagePercent > 90 && metrics.usagePercent <= 100);
  card.classList.toggle("kit-card--ok", metrics.usagePercent <= 90);
  infoBox.classList.toggle("load-total--danger", metrics.usagePercent > 100);
  infoBox.classList.toggle("load-total--warn", metrics.usagePercent > 90 && metrics.usagePercent <= 100);
  infoBox.classList.toggle("load-total--ok", metrics.usagePercent <= 90);
}

function groupPill(summary, supply, usagePercent, isMuted = false) {
  const pillClass = usagePercent >= 100
    ? "group-pill--bad"
    : usagePercent >= 90
      ? "group-pill--warn"
      : "group-pill--ok";
  return `
    <span class="group-pill ${pillClass}${isMuted ? " group-pill--muted" : ""}" title="${summary.name}">
      <span class="group-pill__name">${summary.name}</span>
      <span class="group-pill__sep">-</span>
      <span class="group-pill__value mono">${formatKw(summary.kw)}</span>
      <span class="group-pill__sep">/</span>
      <span class="group-pill__value mono">${formatNumber(usagePercent, 0)}%</span>
    </span>
  `;
}

function groupPills(groups, isMuted = false) {
  if (!groups.length) return "";
  return `<span class="group-pill-list">${groups.map((group) => groupNamePill(group, isMuted)).join("")}</span>`;
}

function groupSummary(group, powerFactor) {
  const kw = groupKw(group);
  const kva = powerFactor > 0 ? kw / powerFactor : 0;
  return {
    group,
    kw,
    kva,
    designKva: kva,
    designAmps: (kva * 1000) / DEFAULT_SINGLE_VOLTAGE
  };
}

function supplyPillLabel(supply, usagePercent = null) {
  const label = `${supply.amps}A/${supply.phase === "three" ? "3P" : "1P"}`;
  return usagePercent == null ? label : `${label} - ${formatNumber(usagePercent, 0)}%`;
}

function assignGroupsToSupplies(groups, supplies, powerFactor) {
  const assignments = new Map(supplies.map((supply) => [supply.name, []]));
  const groupAssignments = new Map();
  const capacities = new Map(supplies.map((supply) => [supply.name, supplyCapacity(supply, powerFactor).pfKw]));

  groups
    .slice()
    .sort((a, b) => b.kw - a.kw || a.name.localeCompare(b.name))
    .forEach((group) => {
      const target = supplies.find((supply) => capacities.get(supply.name) > group.kw)
        || supplies[supplies.length - 1];
      if (target) {
        assignments.get(target.name).push(group);
        groupAssignments.set(group.group, target);
      }
    });

  return { assignments, capacities, groupAssignments };
}

function allocateGroupsToPhases(groups, supply) {
  const phases = [
    { name: "Phase 1", load: 0, groups: [] },
    { name: "Phase 2", load: 0, groups: [] },
    { name: "Phase 3", load: 0, groups: [] }
  ];
  const unassigned = [];
  const sortedGroups = groups.slice().sort((a, b) => b.designAmps - a.designAmps);

  sortedGroups.forEach((group) => {
    const groupAmps = groupSupplyCurrent(group, supply);
    const target = phases
      .slice()
      .sort((a, b) => a.load - b.load)
      .find((phase) => phase.load + groupAmps <= supply.amps);

    if (!target) {
      unassigned.push(group);
      return;
    }

    const realPhase = phases.find((phase) => phase.name === target.name);
    realPhase.load += groupAmps;
    realPhase.groups.push(group);
  });

  return { phases, unassigned, fits: unassigned.length === 0 && phases.every((phase) => phase.groups.length > 0) };
}

function phaseCell(phase, phaseAmps, isMuted = false) {
  const loadPercent = phaseAmps > 0 ? (phase.load / phaseAmps) * 100 : 0;
  const loadText = `${formatAmps(phase.load)} · ${formatNumber(loadPercent, 0)}%`;
  return `
    <div class="phase-cell${isMuted ? " phase-cell--muted" : ""}">
      <span class="phase-load mono">${loadText}</span>
      ${groupPills(phase.groups, isMuted)}
    </div>
  `;
}

function assignedGroupPills(groups, supply, powerFactor) {
  if (!groups.length) return "";
  const capacity = supplyCapacity(supply, powerFactor);
  return `<span class="group-pill-list">
    ${groups.map((group) => {
      const usagePercent = capacity.pfKw > 0
        ? (group.kw / capacity.pfKw) * 100
        : 0;
      return groupPill(group, supply, usagePercent);
    }).join("")}
  </span>`;
}

function resolveGroupSupply(group, supplies, powerFactor) {
  const chosen = supplies.find((supply) => supply.name === group.selectedSupply);
  if (chosen) return chosen;
  return suggestSinglePhaseSupply(group, supplies, powerFactor) || supplies[0] || null;
}

function renderSupplyTable(target, supplies, powerFactor, groups) {
  if (!target) return;
  const summaries = groupSummaries(groups, powerFactor);
  const allowThreePhase = summaries.length >= 3;
  target.innerHTML = "";

  const rows = supplies
    .map((supply) => {
      const capacity = supplyCapacity(supply, powerFactor);
      const assignedGroups = [];
      if (supply.phase === "single") {
        summaries.forEach((summary) => {
          const resolved = resolveGroupSupply(summary.group, supplies, powerFactor);
          if (resolved && resolved.name === supply.name) {
            assignedGroups.push(summary);
          }
        });
      } else {
        const phaseAllocations = assignGroupsToSupplies(summaries, supplies, powerFactor);
        const groupsForSupply = phaseAllocations.assignments.get(supply.name) || [];
        assignedGroups.push(...groupsForSupply);
      }
      const assignedLoadKw = assignedGroups.reduce((sum, group) => sum + group.kw, 0);
      const visible = assignedGroups.length > 0 && (supply.phase !== "three" || allowThreePhase);
      const phaseAllocation = supply.phase === "three" && visible
        ? allocateGroupsToPhases(assignedGroups, supply)
        : null;
      return {
        supply,
        capacity,
        assignedGroups,
        assignedLoadKw,
        visible,
        phaseAllocation
      };
    })
    .filter((row) => row.visible)
    .sort((a, b) => a.supply.amps - b.supply.amps);

  if (rows.some((row) => row.supply.phase === "three")) {
    let promoted = true;
    while (promoted) {
      promoted = false;
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        if (row.supply.phase !== "three" || row.assignedGroups.length === 0) continue;
        const phaseAllocation = allocateGroupsToPhases(row.assignedGroups, row.supply);
        if (phaseAllocation.fits) continue;
        const nextRow = rows.slice(index + 1).find((candidate) => candidate.supply.phase === "three");
        if (!nextRow) continue;
        nextRow.assignedGroups = nextRow.assignedGroups.concat(row.assignedGroups);
        nextRow.assignedLoadKw += row.assignedLoadKw;
        row.assignedGroups = [];
        row.assignedLoadKw = 0;
        row.visible = true;
        row.phaseAllocation = null;
        promoted = true;
      }
    }
  }

  rows
    .filter((row) => row.visible)
    .forEach(({ supply, capacity, assignedGroups }) => {
      const row = document.createElement("tr");
      const finalPhaseAllocation = supply.phase === "three" && assignedGroups.length > 0
        ? allocateGroupsToPhases(assignedGroups, supply)
        : null;
      if (supply.phase === "three") {
        row.innerHTML = `
          <td data-label="Supply">${supply.name}</td>
          <td data-label="Rating" class="mono">${formatAmps(supply.amps)}</td>
          
          <td data-label="Voltage" class="mono">${formatVolts(supply.voltage)}</td>
          <td data-label="Max kilowatt">${capabilityCell(capacity.rawKw, formatKw)}</td>
          <td data-label="PF calc">${capabilityCell(capacity.pfKw, formatKw)}</td>
          ${finalPhaseAllocation ? finalPhaseAllocation.phases.map((phase) => `<td class="assignment-cell assignment-cell--phase" data-label="${phase.name}">${phaseCell(phase, supply.amps)}</td>`).join("") : ""}
          <td class="assignment-cell assignment-cell--recommendation" data-label="Suitable supply for groups">
            ${assignedGroupPills(assignedGroups, supply, powerFactor)}
          </td>
        `;
      } else {
        row.innerHTML = `
          <td data-label="Supply">${supply.name}</td>
          <td data-label="Rating" class="mono">${formatAmps(supply.amps)}</td>
          <td data-label="Voltage" class="mono">${formatVolts(supply.voltage)}</td>
          <td data-label="Max kilowatt">${capabilityCell(capacity.rawKw, formatKw)}</td>
          <td data-label="PF calc">${capabilityCell(capacity.pfKw, formatKw)}</td>
          <td class="assignment-cell assignment-cell--recommendation" data-label="Suitable supply for groups">
            ${assignedGroupPills(assignedGroups, supply, powerFactor)}
          </td>
        `;
      }
      target.append(row);
    });
}

function setDesignMetrics(totalKw, powerFactor) {
  elements.equipmentTotalKw.textContent = formatKw(totalKw);
  return powerFactor > 0 ? totalKw / powerFactor : 0;
}

function setActiveView(view) {
  const loadActive = view === "load-groups";
  const distroActive = view === "distro";
  const powerPlanActive = view === "power-plan";
  const powerPlanExportActive = view === "power-plan-export";
  if (elements.loadGroupsTab) {
    elements.loadGroupsTab.classList.toggle("is-active", loadActive);
    elements.loadGroupsTab.setAttribute("aria-selected", loadActive ? "true" : "false");
  }
  if (elements.distroTab) {
    elements.distroTab.classList.toggle("is-active", distroActive);
    elements.distroTab.setAttribute("aria-selected", distroActive ? "true" : "false");
  }
  if (elements.powerPlanTab) {
    elements.powerPlanTab.classList.toggle("is-active", powerPlanActive);
    elements.powerPlanTab.setAttribute("aria-selected", powerPlanActive ? "true" : "false");
  }
  if (elements.powerPlanExportTab) {
    elements.powerPlanExportTab.classList.toggle("is-active", powerPlanExportActive);
    elements.powerPlanExportTab.setAttribute("aria-selected", powerPlanExportActive ? "true" : "false");
  }
  if (elements.loadGroupsPanel) {
    elements.loadGroupsPanel.hidden = !loadActive;
  }
  if (elements.distroPanel) {
    elements.distroPanel.hidden = !distroActive;
  }
  if (elements.powerPlanPanel) {
    elements.powerPlanPanel.hidden = !powerPlanActive;
  }
  if (elements.powerPlanExportPanel) {
    elements.powerPlanExportPanel.hidden = !powerPlanExportActive;
  }
  if (powerPlanActive) {
    renderPowerPlan();
  }
  if (powerPlanExportActive) {
    renderPowerPlanExport();
  }
}

function updateGroupOutputs(groups, powerFactor) {
  groups.forEach((group) => {
    const summary = groupSummary(group, powerFactor);
    summary.supplyCount = Math.max(numericValue(group.supplyCount ?? 1), 1);
    const totalKw = summary.kw;
    group.card.querySelector(".group-kw").textContent = formatKw(totalKw);
    const select = group.card.querySelector(".group-supply-select");
    if (select) {
      renderGroupSupplySelect(select, summary, powerFactor);
    }
    updateGroupSupplyMeta(group.card, summary, powerFactor);

    Array.from(group.card.querySelectorAll(".kit-items .kit-item")).forEach((row, index) => {
      const item = group.items[index];
      row.querySelector(".item-total").textContent = formatKw(itemKw(item));
    });
  });
}

function updateDistroOutputs() {
  projectDistros().forEach((distro) => {
    updateDistroCard(distro.card, distro);
  });
}

function updateStatus(groups, totalKw, powerFactor) {
  const messages = [];
  const itemCount = groups.reduce((sum, group) => sum + group.items.length, 0);
  const hasInvalidDemand = groups.some((group) => group.items.some((item) => item.demandPercent > 100));

  if (!groups.length || itemCount === 0 || totalKw <= 0) {
    messages.push("Add at least one kit item to calculate the job power requirement.");
  }
  if (powerFactor <= 0 || powerFactor > 1) {
    messages.push("Power factor should be greater than 0 and no more than 1.");
  }
  if (hasInvalidDemand) {
    messages.push("Demand percentage is normally between 0 and 100.");
  }

  elements.statusPanel.classList.toggle("is-visible", messages.length > 0);
  elements.statusPanel.innerHTML = messages.map((message) => `<strong>Check:</strong> ${message}`).join(" ");
}

function recalculate() {
  const groups = projectGroups();
  const powerFactor = activePowerFactor();
  const totalKw = groups.reduce((sum, group) => sum + groupKw(group), 0);
  setDesignMetrics(totalKw, powerFactor);
  updateGroupOutputs(groups, powerFactor);
  updateDistroOutputs();
  renderSupplyTable(elements.supplyBody, singlePhaseSupplies(), powerFactor, groups);
  updateStatus(groups, totalKw, powerFactor);
  renderPowerPlan();
  persistDraftProject();
}

function createKitItem(target, data = {}) {
  const fragment = elements.kitItemTemplate.content.cloneNode(true);
  const row = fragment.querySelector(".kit-item");
  row.querySelector(".input-item").value = data.item ?? "";
  row.querySelector(".input-qty").value = data.qty ?? 1;
  row.querySelector(".input-watts").value = data.watts ?? 0;
  row.querySelector(".input-demand").value = data.demandPercent ?? 100;
  row.addEventListener("input", recalculate);
  row.querySelector(".remove-item").addEventListener("click", () => {
    row.remove();
    recalculate();
  });
  target.append(fragment);
}

function createGroup(data = {}) {
  const fragment = elements.groupTemplate.content.cloneNode(true);
  const card = fragment.querySelector(".kit-card");
  const itemTarget = card.querySelector(".kit-items");
  card.dataset.groupId = data.id || createGroupId();
  card.querySelector(".group-name").value = data.name ?? "New kit group";

  const items = Array.isArray(data.items) && data.items.length
    ? data.items
    : [{ item: "", qty: 1, watts: 0, demandPercent: 100 }];
  items.forEach((item) => createKitItem(itemTarget, item));

  const groupLike = {
    items: items.map((item) => normalizeLegacyItem(item))
  };
  renderGroupSupplySelect(
    card.querySelector(".group-supply-select"),
    groupLike,
    activePowerFactor()
  );
  const supplyCountSelect = card.querySelector(".group-supply-count-select");
  if (supplyCountSelect) {
    supplyCountSelect.value = String(Math.max(numericValue(data.supplyCount ?? 1), 1));
  }
  if (data.selectedSupply) {
    const select = card.querySelector(".group-supply-select");
    if (Array.from(select.options).some((option) => option.value === data.selectedSupply)) {
      select.value = data.selectedSupply;
    }
  }

  card.addEventListener("input", recalculate);
  card.addEventListener("change", recalculate);
  card.querySelector(".add-item").addEventListener("click", () => {
    createKitItem(itemTarget, { item: "", qty: 1, watts: 0, demandPercent: 100 });
    recalculate();
    itemTarget.lastElementChild?.querySelector(".input-item")?.focus();
  });
  card.querySelector(".duplicate-group").addEventListener("click", () => {
    const group = projectGroups().find((item) => item.card === card);
    createGroup({ name: `${group.name} copy`, items: group.items, selectedSupply: group.selectedSupply, supplyCount: group.supplyCount });
    recalculate();
  });
  card.querySelector(".remove-group").addEventListener("click", () => {
    card.remove();
    recalculate();
  });

  elements.groupList.append(fragment);
}

function createDistroEditorOutput(target, data = {}) {
  const fragment = elements.distroOutputTemplate.content.cloneNode(true);
  const row = fragment.querySelector(".distro-editor__output");
  row.dataset.outputId = data.id || `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const supplySelect = row.querySelector(".distro-editor__output-select");
  renderSupplySelectOptions(supplySelect, allSupplyCatalog(), data.supply || "", true);
  row.querySelector(".distro-editor__output-qty").value = data.qty ?? 1;

  row.addEventListener("input", updateDistroEditorPreview);
  row.addEventListener("change", updateDistroEditorPreview);
  row.querySelector(".remove-output").addEventListener("click", () => {
    row.remove();
    updateDistroEditorPreview();
  });

  target.append(fragment);
}

function distroEditorOutputs() {
  return Array.from(elements.distroEditorOutputs?.querySelectorAll(".distro-editor__output") || []).map((row, index) => ({
    id: row.dataset.outputId || `out_${index + 1}_${Math.random().toString(36).slice(2, 8)}`,
    supply: row.querySelector(".distro-editor__output-select")?.value || "",
    qty: Math.max(numericValue(row.querySelector(".distro-editor__output-qty")?.value || 1), 1)
  }));
}

function updateDistroEditorPreview() {
  if (!elements.distroNamePreview || !elements.distroInputFeed) return;
  const outputs = distroEditorOutputs();
  elements.distroNamePreview.textContent = buildDistroName(elements.distroInputFeed.value, outputs);
}

function clearDistroEditor() {
  if (elements.distroInputFeed) elements.distroInputFeed.value = "";
  if (elements.distroImageUrl) elements.distroImageUrl.value = "";
  if (elements.distroEditorOutputs) elements.distroEditorOutputs.innerHTML = "";
  updateDistroEditorPreview();
}

function openDistroEditor(distro = null) {
  if (!elements.distroDialog) return;
  elements.distroDialog.dataset.editingId = distro?.id || "";
  elements.distroDialog.hidden = false;
  elements.distroDialog.classList.add("is-open");
  elements.distroInputFeed.innerHTML = "";
  renderSupplySelectOptions(elements.distroInputFeed, allSupplyCatalog(), distro?.inputSupply || "", true);
  if (elements.distroImageUrl) elements.distroImageUrl.value = distro?.imageUrl || "";
  elements.distroEditorOutputs.innerHTML = "";
  const outputs = Array.isArray(distro?.outputs) && distro.outputs.length ? distro.outputs : [{ qty: 1, supply: "" }];
  outputs.forEach((output) => createDistroEditorOutput(elements.distroEditorOutputs, output));
  updateDistroEditorPreview();
}

function closeDistroEditor() {
  if (!elements.distroDialog) return;
  elements.distroDialog.hidden = true;
  elements.distroDialog.classList.remove("is-open");
  elements.distroDialog.dataset.editingId = "";
  clearDistroEditor();
}

function readDistroEditor() {
  return {
    id: elements.distroDialog?.dataset.editingId || `distro_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    inputSupply: elements.distroInputFeed?.value || "",
    imageUrl: elements.distroImageUrl?.value.trim() || "",
    outputs: distroEditorOutputs()
  };
}

function updateDistroCard(card, distro) {
  if (!card) return;
  const inputSupply = distro.inputSupply || "";
  const outputs = Array.isArray(distro.outputs) ? distro.outputs.map(normalizeDistroOutput) : [];
  const name = buildDistroName(inputSupply, outputs);
  const inputSummary = distroInputSummary(inputSupply);
  const outputSummary = distroOutputsSummary(outputs);
  const imageUrl = distro.imageUrl || "";
  card._distroData = { id: distro.id, inputSupply, imageUrl, outputs, name };
  card.dataset.distroId = distro.id || card.dataset.distroId || "";
  const nameEl = card.querySelector(".distro-name");
  const inputLine = card.querySelector(".distro-input-line");
  const outputLine = card.querySelector(".distro-output-line");
  const imageEl = card.querySelector(".distro-image");
  const imageUrlLine = card.querySelector(".distro-image-url-line");
  if (nameEl) nameEl.textContent = name;
  if (inputLine) inputLine.textContent = inputSummary;
  if (outputLine) outputLine.textContent = outputSummary;
  if (imageUrlLine) {
    if (imageUrl) {
      imageUrlLine.textContent = imageUrl;
      imageUrlLine.hidden = false;
    } else {
      imageUrlLine.textContent = "";
      imageUrlLine.hidden = true;
    }
  }
  if (imageEl) {
    if (imageUrl) {
      imageEl.src = imageUrl;
      imageEl.hidden = false;
      imageEl.alt = distro.name ? `${distro.name} image` : "Distro image";
    } else {
      imageEl.removeAttribute("src");
      imageEl.hidden = true;
    }
  }
}

function createDistro(data = {}) {
  const fragment = elements.distroTemplate.content.cloneNode(true);
  const card = fragment.querySelector(".distro-card");
  const normalized = {
    id: data.id || `distro_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    inputSupply: data.inputSupply || "",
    imageUrl: data.imageUrl || "",
    outputs: Array.isArray(data.outputs) ? data.outputs.map(normalizeDistroOutput) : [],
    name: data.name || ""
  };
  updateDistroCard(card, normalized);
  card.querySelector(".edit-distro").addEventListener("click", () => {
    openDistroEditor(card._distroData);
  });
  card.querySelector(".remove-distro").addEventListener("click", () => {
    card.remove();
    recalculate();
  });

  elements.distroList.append(fragment);
  return card;
}

function loadDistros(distros = [], options = {}) {
  if (!elements.distroList) return;
  appDistros = Array.isArray(distros) ? distros : [];
  elements.distroList.innerHTML = "";
  appDistros.forEach(createDistro);
  if (!options.skipRecalculate) {
    recalculate();
  }
}

function loadGroups(groups = [], options = {}) {
  elements.groupList.innerHTML = "";
  groups.forEach(createGroup);
  if (!groups.length) createGroup({
    name: "Group 1",
    items: [{ item: "Starter item", qty: 1, watts: 100, demandPercent: 100 }]
  });
  if (!options.skipRecalculate) {
    recalculate();
  }
}

function blankProject() {
  const preset = EQUIPMENT_PRESETS.custom;
  elements.projectDate.value = "";
  elements.projectTitle.value = preset.title;
  elements.venueName.value = "";
  elements.powerFactor.value = formatPowerFactor(preset.powerFactor);
  supplyAvailability.single = [...DEFAULT_SINGLE_PHASE_SUPPLIES];
  supplyAvailability.three = [...DEFAULT_THREE_PHASE_SUPPLIES];
  powerPlanState = defaultPowerPlanState();
  plannerLinkState.fromNodeId = null;
  loadGroups(preset.groups);
  loadDistros(appDistros);
  renderPowerPlan();
  persistDraftProject();
}

function currentProjectData() {
  const groups = projectGroups().map(({ id, name, selectedSupply, supplyCount, items }) => ({ id, name, selectedSupply, supplyCount, items }));
  const distros = plannerDistroSnapshot();
  const date = elements.projectDate.value.trim() || "Undated";
  const project = elements.projectTitle.value.trim() || "Untitled project";
  const venue = elements.venueName.value.trim() || "Untitled venue";
  const [datePart, projectPart, venuePart] = projectKeyParts(date, project, venue);
  return {
    id: `${datePart}_${projectPart}_${venuePart}`,
    fileName: `${datePart}_${projectPart}_${venuePart}.json`,
    date,
    title: project,
    venue,
    powerFactor: activePowerFactor(),
    hasSinglePhasePower: supplyAvailability.single.length > 0,
    hasThreePhasePower: supplyAvailability.three.length > 0,
    supplyAvailability: {
      single: [...supplyAvailability.single],
      three: [...supplyAvailability.three]
    },
    groups,
    distros,
    powerPlan: persistablePowerPlanState(),
    savedAt: new Date().toISOString()
  };
}

function persistDraftProject() {
  appState.draft = currentProjectData();
  queuePersistState();
}

function applyProject(project = {}) {
  elements.projectDate.value = project.date ?? "";
  elements.projectTitle.value = project.title ?? "Power Calculator - Custom Build";
  elements.venueName.value = project.venue ?? "";
  elements.powerFactor.value = formatPowerFactor(project.powerFactor ?? 0.8);
  supplyAvailability.single = Array.isArray(project.supplyAvailability?.single)
    ? [...project.supplyAvailability.single]
    : [...DEFAULT_SINGLE_PHASE_SUPPLIES];
  supplyAvailability.three = Array.isArray(project.supplyAvailability?.three)
    ? [...project.supplyAvailability.three]
    : [...DEFAULT_THREE_PHASE_SUPPLIES];
  const nextDistros = normalizeDistros(project).length ? normalizeDistros(project) : appDistros;
  plannerLinkState.fromNodeId = null;
  loadGroups(normalizeGroups(project), { skipRecalculate: true });
  loadDistros(nextDistros, { skipRecalculate: true });
  powerPlanState = normalizePowerPlanState(project.powerPlan);
  recalculate();
}

function syncLocalFallback(state) {
  try {
    localStorage.setItem(SAVED_PROJECTS_KEY, JSON.stringify(state.projects || []));
    localStorage.setItem(DRAFT_PROJECT_KEY, JSON.stringify(state.draft || null));
  } catch {
    // Ignore localStorage failures; the file-backed store is the source of truth.
  }
}

function normalizeAppState(raw) {
  return {
    draft: raw && typeof raw === "object" ? raw.draft ?? null : null,
    projects: Array.isArray(raw?.projects) ? raw.projects : []
  };
}

function parseJsExport(text, exportName) {
  const pattern = new RegExp(`^\\s*globalThis\\.${exportName}\\s*=\\s*([\\s\\S]*?);\\s*$`);
  const match = String(text || "").match(pattern);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

async function readProjectsFile() {
  try {
    const response = await fetch(PROJECTS_ENDPOINT, { cache: "no-store" });
    if (!response.ok) return null;
    const text = await response.text();
    return normalizeAppState(parseJsExport(text, "POWER_PROJECTS"));
  } catch {
    return null;
  }
}

async function readDistrosFile() {
  try {
    const response = await fetch(DISTROS_ENDPOINT, { cache: "no-store" });
    if (!response.ok) return [];
    const text = await response.text();
    const parsed = parseJsExport(text, "POWER_DISTROS");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function refreshFileBackedState() {
  const fileState = await readProjectsFile();
  if (fileState && (fileState.projects.length || fileState.draft)) {
    appState = fileState;
  }

  appDistros = await readDistrosFile();

  syncLocalFallback(appState);
  return appState;
}

async function writeProjectsFile(state) {
  try {
    await fetch(PROJECTS_ENDPOINT, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(state)
    });
    return true;
  } catch {
    return false;
  }
}

async function writeDistrosFile(distros) {
  try {
    await fetch(DISTROS_ENDPOINT, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        distros: Array.isArray(distros) ? distros : []
      })
    });
    return true;
  } catch {
    return false;
  }
}

function persistDistrosState() {
  appDistros = projectDistros().map(({ id, name, inputSupply, imageUrl, outputs }) => ({ id, name, inputSupply, imageUrl, outputs }));
  return writeDistrosFile(appDistros);
}

async function flushPersistState() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  syncLocalFallback(appState);
  await writeProjectsFile(appState);
}

function queuePersistState() {
  syncLocalFallback(appState);
  if (persistTimer) {
    clearTimeout(persistTimer);
  }
  persistTimer = window.setTimeout(async () => {
    persistTimer = null;
    await writeProjectsFile(appState);
  }, 150);
}

async function hydrateAppState() {
  const fileState = await refreshFileBackedState();
  if (fileState.projects.length > 0 || fileState.draft) return;

  try {
    const localState = {
      draft: JSON.parse(localStorage.getItem(DRAFT_PROJECT_KEY) || "null"),
      projects: JSON.parse(localStorage.getItem(SAVED_PROJECTS_KEY) || "[]")
    };
    if ((Array.isArray(localState.projects) && localState.projects.length) || localState.draft) {
      appState = normalizeAppState(localState);
      queuePersistState();
      return;
    }
  } catch {
    // fall through to an empty app state
  }

  if (!appState.projects) {
    appState.projects = [];
  }
  appDistros = await readDistrosFile();
  syncLocalFallback(appState);
}

function renderSavedProjects() {
  const projects = savedProjects();
  elements.savedProjectList.innerHTML = "";

  const sortedProjects = projects
    .slice()
    .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));

  if (!sortedProjects.length) {
    elements.savedProjectList.innerHTML = `<p class="empty-saved">No saved jobs yet.</p>`;
    return;
  }

  sortedProjects.forEach((project) => {
    const row = document.createElement("div");
    row.className = "saved-project-row";
    const groups = normalizeGroups(project);
    const itemCount = groups.reduce((sum, group) => sum + group.items.length, 0);
    row.innerHTML = `
      <button class="saved-project-button" type="button" data-project-id="${project.id}">
        <span class="saved-project-button__meta">
        <strong>${project.title}</strong>
        <span>${project.date ? `${project.date} / ` : ""}${project.venue ? `${project.venue} / ` : ""}Saved / ${groups.length} group${groups.length === 1 ? "" : "s"} / ${itemCount} item${itemCount === 1 ? "" : "s"} / PF ${project.powerFactor ?? 0.9}</span>
        </span>
      </button>
      <button class="saved-project-delete" type="button" data-delete-project="${project.id}" aria-label="Delete ${project.title}">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M18 6 6 18"></path>
          <path d="m6 6 12 12"></path>
        </svg>
      </button>
    `;
    elements.savedProjectList.append(row);
  });
}

async function saveCurrentProject() {
  const data = currentProjectData();
  const projectsBeforeSave = savedProjects();
  const previousProject = projectsBeforeSave.find((project) => project.id === data.id);
  const existing = projectsBeforeSave.filter((project) => project.id !== data.id);
  const projects = [{ ...data, id: previousProject?.id || data.id }, ...existing];
  storeSavedProjects(projects);
  persistDraftProject();
  await flushPersistState();
  renderSavedProjects();
  elements.statusPanel.classList.add("is-visible");
  elements.statusPanel.innerHTML = `<strong>Saved:</strong> ${data.title}`;
}

function loadSavedProject(id) {
  const project = savedProjects().find((item) => item.id === id);
  if (!project) return;
  applyProject(project);
  appState.draft = currentProjectData();
  persistDraftProject();
  closeLoadDialog();
}

async function deleteSavedProject(id) {
  const projects = savedProjects().filter((project) => project.id !== id);
  storeSavedProjects(projects);
  if (appState.draft?.id === id) {
    appState.draft = null;
  }
  await flushPersistState();
  renderSavedProjects();
}

async function openLoadDialog() {
  await refreshFileBackedState();
  loadDistros(appDistros);
  renderSavedProjects();
  elements.loadDialog.hidden = false;
}

function closeLoadDialog() {
  elements.loadDialog.hidden = true;
}

function safeFileName(value) {
  return (value || "power-calculator")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80) || "power-calculator";
}

function setExportState(isExporting) {
  document.body.classList.toggle("is-exporting", isExporting);
  elements.exportPdf.disabled = isExporting;
  elements.exportPdf.innerHTML = isExporting
    ? "Exporting..."
    : `
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"></path>
        <path d="M14 2v6h6"></path>
        <path d="M12 18v-6"></path>
        <path d="m9 15 3 3 3-3"></path>
      </svg>
      PDF
    `;
}

function showStatus(message) {
  elements.statusPanel.classList.add("is-visible");
  elements.statusPanel.innerHTML = message;
}

async function captureElement(element, skipImages = false) {
  return window.html2canvas(element, {
    backgroundColor: "#f4f4f1",
    scale: 1,
    useCORS: true,
    allowTaint: false,
    imageTimeout: 8000,
    logging: false,
    scrollX: 0,
    scrollY: 0,
    windowWidth: element.scrollWidth,
    windowHeight: element.scrollHeight,
    ignoreElements: (element) => skipImages && element.tagName === "IMG"
  });
}

async function captureExportImage(element) {
  const canvas = await captureElement(element);
  try {
    return { canvas, image: canvas.toDataURL("image/png"), skippedImages: false };
  } catch (error) {
    console.warn("Screenshot export was tainted; retrying without images", error);
    const fallbackCanvas = await captureElement(element, true);
    return { canvas: fallbackCanvas, image: fallbackCanvas.toDataURL("image/png"), skippedImages: true };
  }
}

async function capturePdfPanel(element) {
  const { canvas, image, skippedImages } = await captureExportImage(element);
  return {
    canvas,
    image,
    skippedImages,
    width: canvas.width,
    height: canvas.height
  };
}

function drawPdfPanelFitPage(pdf, panel, layout, options = {}) {
  const { startOnNewPage = false } = options;
  if (startOnNewPage) {
    pdf.addPage();
  }
  const scale = Math.min(layout.maxWidth / panel.width, layout.maxHeight / panel.height, 1);
  const drawWidth = panel.width * scale;
  const drawHeight = panel.height * scale;
  const x = layout.margin + (layout.maxWidth - drawWidth) / 2;
  const y = layout.margin + (layout.maxHeight - drawHeight) / 2;
  pdf.addImage(panel.image, "PNG", x, y, drawWidth, drawHeight);
}

function pdfLayout(pdf) {
  const margin = 18;
  const gap = 10;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  return {
    margin,
    gap,
    pageWidth,
    pageHeight,
    maxWidth: pageWidth - margin * 2,
    maxHeight: pageHeight - margin * 2
  };
}

function panelScaleForPage(panels, layout) {
  const widestPanel = Math.max(...panels.map((panel) => panel.width));
  const totalPanelHeight = panels.reduce((sum, panel) => sum + panel.height, 0);
  const totalGap = layout.gap * Math.max(panels.length - 1, 0);
  return Math.min(
    layout.maxWidth / widestPanel,
    (layout.maxHeight - totalGap) / totalPanelHeight
  );
}

function drawPdfPanel(pdf, panel, state, layout, scale) {
  const drawWidth = panel.width * scale;
  const drawHeight = panel.height * scale;
  const x = layout.margin + (layout.maxWidth - drawWidth) / 2;

  pdf.addImage(panel.image, "PNG", x, state.y, drawWidth, drawHeight);
  state.y += drawHeight + layout.gap;
}

function drawPanelGroup(pdf, panels, layout, scale, state) {
  panels.forEach((panel) => drawPdfPanel(pdf, panel, state, layout, scale));
}

function sliceCanvas(canvas, startY, height) {
  const slice = document.createElement("canvas");
  slice.width = canvas.width;
  slice.height = height;
  const context = slice.getContext("2d");
  context.drawImage(canvas, 0, startY, canvas.width, height, 0, 0, canvas.width, height);
  return slice;
}

function drawPdfPanelPages(pdf, panel, layout, options = {}) {
  const { startOnNewPage = false } = options;
  const scale = Math.min(layout.maxWidth / panel.width, 1);
  const pagePixelHeight = Math.max(Math.floor(layout.maxHeight / scale), 1);
  let offsetY = 0;
  let firstSlice = true;

  while (offsetY < panel.height) {
    if ((startOnNewPage && firstSlice) || (!firstSlice)) {
      pdf.addPage();
    }

    const sliceHeight = Math.min(pagePixelHeight, panel.height - offsetY);
    const slice = sliceCanvas(panel.canvas, offsetY, sliceHeight);
    const image = slice.toDataURL("image/png");
    const drawWidth = panel.width * scale;
    const drawHeight = sliceHeight * scale;
    const x = layout.margin + (layout.maxWidth - drawWidth) / 2;

    pdf.addImage(image, "PNG", x, layout.margin, drawWidth, drawHeight);
    offsetY += sliceHeight;
    firstSlice = false;
  }
}

function activeViewName() {
  if (elements.powerPlanExportTab?.getAttribute("aria-selected") === "true") return "power-plan-export";
  if (elements.powerPlanTab?.getAttribute("aria-selected") === "true") return "power-plan";
  if (elements.distroTab?.getAttribute("aria-selected") === "true") return "distro";
  return "load-groups";
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function settleExportView() {
  await nextFrame();
  await nextFrame();
}

async function capturePdfView(view, panel, options = {}) {
  const {
    captureSelector = null,
    viewportWidth = 1800,
    beforeCapture = null
  } = options;
  setActiveView(view);
  await settleExportView();

  const staging = document.createElement("div");
  staging.className = "pdf-export-staging";
  staging.style.position = "fixed";
  staging.style.left = "-200vw";
  staging.style.top = "0";
  staging.style.width = `${viewportWidth}px`;
  staging.style.minWidth = `${viewportWidth}px`;
  staging.style.maxWidth = `${viewportWidth}px`;
  staging.style.padding = "10px 0 28px";
  staging.style.background = "#f4f4f1";
  staging.style.zIndex = "-1";

  const topbarClone = document.querySelector(".topbar")?.cloneNode(true);
  const tabsClone = document.querySelector(".view-tabs")?.cloneNode(true);
  const panelClone = panel?.cloneNode(true);

  if (panelClone instanceof HTMLElement) {
    panelClone.hidden = false;
  }

  [topbarClone, tabsClone, panelClone].forEach((node) => {
    if (node) staging.append(node);
  });

  if (panel instanceof HTMLElement && panelClone instanceof HTMLElement) {
    const sourceCanvases = [...panel.querySelectorAll("canvas")];
    const cloneCanvases = [...panelClone.querySelectorAll("canvas")];
    sourceCanvases.forEach((sourceCanvas, index) => {
      const cloneCanvas = cloneCanvases[index];
      if (!(cloneCanvas instanceof HTMLCanvasElement) || !(sourceCanvas instanceof HTMLCanvasElement)) return;
      cloneCanvas.width = sourceCanvas.width;
      cloneCanvas.height = sourceCanvas.height;
      cloneCanvas.style.width = sourceCanvas.style.width;
      cloneCanvas.style.height = sourceCanvas.style.height;
      const cloneContext = cloneCanvas.getContext("2d");
      if (!cloneContext) return;
      cloneContext.clearRect(0, 0, cloneCanvas.width, cloneCanvas.height);
      cloneContext.drawImage(sourceCanvas, 0, 0);
    });
  }

  document.body.append(staging);

  try {
    const captureTarget = captureSelector && panelClone instanceof HTMLElement
      ? panelClone.querySelector(captureSelector)
      : null;
    if (typeof beforeCapture === "function") {
      beforeCapture({
        staging,
        panelClone,
        captureTarget
      });
      await nextFrame();
    }
    return await capturePdfPanel(captureTarget || staging);
  } finally {
    staging.remove();
  }
}

async function exportPdf() {
  if (!window.html2canvas || !window.jspdf?.jsPDF) {
    showStatus("<strong>PDF export unavailable:</strong> Screenshot/PDF libraries did not load.");
    return;
  }

  closeLoadDialog();
  hideFloatingTooltip();
  setExportState(true);
  const previousView = activeViewName();

  try {
    const fileName = `${safeFileName(`${elements.projectDate.value}_${elements.projectTitle.value}_${elements.venueName.value}`)}.pdf`;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a4",
      compress: true
    });

    const exportViews = [
      { view: "load-groups", panel: elements.loadGroupsPanel, fitToPage: false },
      {
        view: "power-plan",
        panel: elements.powerPlanPanel,
        fitToPage: false,
        viewportWidth: 2200,
        beforeCapture: ({ panelClone }) => {
          if (!(panelClone instanceof HTMLElement) || !(elements.plannerCanvas instanceof HTMLElement)) return;
          const sourceCanvas = elements.plannerCanvas;
          const plannerShell = panelClone.querySelector(".power-plan-shell");
          const plannerWorkspace = panelClone.querySelector(".power-plan-workspace");
          const cloneCanvas = panelClone.querySelector("#planner-canvas");

          if (plannerShell instanceof HTMLElement) {
            plannerShell.style.height = "auto";
            plannerShell.style.minHeight = "0";
            plannerShell.style.gridTemplateRows = "auto auto";
          }

          if (plannerWorkspace instanceof HTMLElement) {
            plannerWorkspace.style.minHeight = "0";
            plannerWorkspace.style.height = "auto";
            plannerWorkspace.style.overflow = "visible";
          }

          if (cloneCanvas instanceof HTMLElement) {
            cloneCanvas.style.overflow = "visible";
            cloneCanvas.style.height = `${Math.max(sourceCanvas.scrollHeight, sourceCanvas.clientHeight)}px`;
            cloneCanvas.style.minHeight = `${Math.max(sourceCanvas.scrollHeight, sourceCanvas.clientHeight)}px`;
            cloneCanvas.style.width = `${Math.max(sourceCanvas.scrollWidth, sourceCanvas.clientWidth)}px`;
            cloneCanvas.style.minWidth = `${Math.max(sourceCanvas.scrollWidth, sourceCanvas.clientWidth)}px`;
          }
        }
      },
      {
        view: "power-plan-export",
        panel: elements.powerPlanExportPanel,
        captureSelector: ".power-plan-export__diagram",
        fitToPage: true,
        viewportWidth: 3200,
        beforeCapture: ({ captureTarget }) => {
          if (!(captureTarget instanceof HTMLElement)) return;
          captureTarget.style.overflow = "visible";
          captureTarget.style.width = "max-content";
          captureTarget.style.maxWidth = "none";
          const stages = captureTarget.querySelector(".power-plan-export__stages");
          if (stages instanceof HTMLElement) {
            stages.style.width = "max-content";
            stages.style.maxWidth = "none";
          }
        }
      }
    ].filter((entry) => entry.panel);

    const panels = [];
    for (const entry of exportViews) {
      panels.push({
        ...(await capturePdfView(entry.view, entry.panel, {
          captureSelector: entry.captureSelector || null,
          viewportWidth: entry.viewportWidth || 1800,
          beforeCapture: entry.beforeCapture || null
        })),
        fitToPage: Boolean(entry.fitToPage)
      });
    }

    const layout = pdfLayout(pdf);
    panels.forEach((panel, index) => {
      if (panel.fitToPage) {
        drawPdfPanelFitPage(pdf, panel, layout, { startOnNewPage: index > 0 });
        return;
      }
      drawPdfPanelPages(pdf, panel, layout, { startOnNewPage: index > 0 });
    });

    const skippedImages = panels.some((panel) => panel.skippedImages);

    pdf.save(fileName);

    showStatus(skippedImages
      ? "<strong>Exported:</strong> PDF download started. Logo image was skipped to avoid a browser security block."
      : "<strong>Exported:</strong> PDF download started.");
  } catch (error) {
    const message = error?.message ? ` ${error.message}` : "";
    showStatus(`<strong>PDF export failed:</strong>${message}`);
    console.error(error);
  } finally {
    setActiveView(previousView);
    setExportState(false);
  }
}

function showFloatingTooltip(anchor) {
  const text = anchor.dataset.tooltip;
  if (!text) return;

  floatingTooltip.textContent = text;
  floatingTooltip.classList.add("is-visible");

  const anchorRect = anchor.getBoundingClientRect();
  const tooltipRect = floatingTooltip.getBoundingClientRect();
  const gap = 7;
  const left = Math.min(
    Math.max(anchorRect.right - tooltipRect.width, gap),
    window.innerWidth - tooltipRect.width - gap
  );
  const top = anchorRect.top > tooltipRect.height + gap * 2
    ? anchorRect.top - tooltipRect.height - gap
    : anchorRect.bottom + gap;

  floatingTooltip.style.left = `${left}px`;
  floatingTooltip.style.top = `${Math.max(gap, top)}px`;
}

function hideFloatingTooltip() {
  floatingTooltip.classList.remove("is-visible");
}

function readPlannerPalettePayload(target) {
  if (!target) return null;
  const kind = target.dataset.kind;
  const refId = target.dataset.refId;
  if (!kind || !refId) return null;
  return { kind, refId };
}

function startPlannerRouting(nodeId) {
  plannerLinkState.fromNodeId = plannerLinkState.fromNodeId === nodeId ? null : nodeId;
  renderPowerPlan();
}

if (elements.plannerCanvas) {
  elements.plannerCanvas.addEventListener("dragover", (event) => {
    event.preventDefault();
  });

  elements.plannerCanvas.addEventListener("drop", (event) => {
    event.preventDefault();
    const raw = event.dataTransfer?.getData("text/powerplan");
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      if (!payload?.kind || !payload?.refId) return;
      const point = plannerCanvasPoint(event);
      addPlannerNode(payload.kind, payload.refId, point.x - 90, point.y - 40);
    } catch {
      // Ignore invalid drag payloads.
    }
  });

  elements.plannerCanvas.addEventListener("click", (event) => {
    const actionButton = event.target.closest("[data-action]");
    const nodeEl = event.target.closest(".planner-node");
    const cyclePhaseButton = event.target.closest("[data-action='cycle-phase']");
    const phaseButton = event.target.closest("[data-action='set-phase']");

    if (cyclePhaseButton) {
      cyclePlannerLinkPhase(cyclePhaseButton.dataset.linkId);
      return;
    }

    if (phaseButton) {
      setPlannerLinkPhase(phaseButton.dataset.linkId, Number.parseInt(phaseButton.dataset.phaseIndex, 10));
      return;
    }

    if (actionButton && nodeEl) {
      const nodeId = nodeEl.dataset.nodeId;
      if (actionButton.dataset.action === "remove") {
        removePlannerNode(nodeId);
        return;
      }
      if (actionButton.dataset.action === "disconnect") {
        disconnectPlannerNode(nodeId);
        return;
      }
      if (actionButton.dataset.action === "route") {
        startPlannerRouting(nodeId);
        return;
      }
    }

    if (!nodeEl || !plannerLinkState.fromNodeId) return;
    const targetNodeId = nodeEl.dataset.nodeId;
    if (plannerLinkState.fromNodeId === targetNodeId) return;
    createPlannerLink(plannerLinkState.fromNodeId, targetNodeId);
  });

  elements.plannerCanvas.addEventListener("pointerdown", (event) => {
    const nodeEl = event.target.closest(".planner-node");
    if (!nodeEl || event.target.closest("button")) return;
    const nodeId = nodeEl.dataset.nodeId;
    const node = powerPlanState.nodes.find((item) => item.id === nodeId);
    if (!node) return;
    const point = plannerCanvasPoint(event);
    plannerDragState = {
      nodeId,
      offsetX: point.x - node.x,
      offsetY: point.y - node.y,
      draggedNodeIds: node.kind === "group" ? [nodeId] : plannerNodeDescendantIds(nodeId),
      startPositions: new Map(
        (node.kind === "group" ? [nodeId] : plannerNodeDescendantIds(nodeId))
          .map((draggedId) => {
            const draggedNode = powerPlanState.nodes.find((item) => item.id === draggedId);
            return [draggedId, { x: draggedNode?.x || 0, y: draggedNode?.y || 0 }];
          })
      )
    };
    nodeEl.classList.add("is-dragging");
  });

  elements.plannerCanvas.addEventListener("pointerover", (event) => {
    const hotspot = event.target.closest(".planner-link-hotspot");
    if (!hotspot) return;
    plannerHoveredLinkId = hotspot.dataset.linkId || null;
    renderPlannerLinks();
  });

  elements.plannerCanvas.addEventListener("pointerout", (event) => {
    const hotspot = event.target.closest(".planner-link-hotspot");
    if (!hotspot || hotspot.contains(event.relatedTarget)) return;
    plannerHoveredLinkId = null;
    renderPlannerLinks();
  });
}

document.addEventListener("dragstart", (event) => {
  const payload = readPlannerPalettePayload(event.target.closest("[data-planner-palette='true']"));
  if (!payload) return;
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData("text/powerplan", JSON.stringify(payload));
});

document.addEventListener("click", (event) => {
  const payload = readPlannerPalettePayload(event.target.closest("[data-planner-palette='true']"));
  if (!payload || event.target.closest("#planner-canvas")) return;
  if (window.getSelection()?.type === "Range") return;
  const sameKindCount = powerPlanState.nodes.filter((node) => node.kind === payload.kind).length;
  addPlannerNode(payload.kind, payload.refId, 48 + sameKindCount * 22, 48 + sameKindCount * 18);
});

document.addEventListener("pointermove", (event) => {
  if (!plannerDragState || !elements.plannerCanvas) return;
  const nodeEl = elements.plannerNodesLayer?.querySelector(`[data-node-id="${plannerDragState.nodeId}"]`);
  if (!nodeEl) return;
  const rect = elements.plannerCanvas.getBoundingClientRect();
  const maxX = Math.max(elements.plannerCanvas.scrollWidth, rect.width) - nodeEl.offsetWidth;
  const maxY = Math.max(elements.plannerCanvas.scrollHeight, rect.height) - nodeEl.offsetHeight;
  const nextRootX = clamp(event.clientX - rect.left + elements.plannerCanvas.scrollLeft - plannerDragState.offsetX, 16, Math.max(maxX, 16));
  const nextRootY = clamp(event.clientY - rect.top + elements.plannerCanvas.scrollTop - plannerDragState.offsetY, 16, Math.max(maxY, 16));
  const rootStart = plannerDragState.startPositions.get(plannerDragState.nodeId) || { x: nextRootX, y: nextRootY };
  const deltaX = nextRootX - rootStart.x;
  const deltaY = nextRootY - rootStart.y;

  plannerDragState.draggedNodeIds.forEach((draggedId) => {
    const draggedNode = powerPlanState.nodes.find((item) => item.id === draggedId);
    const draggedEl = elements.plannerNodesLayer?.querySelector(`[data-node-id="${draggedId}"]`);
    const start = plannerDragState.startPositions.get(draggedId);
    if (!draggedNode || !draggedEl || !start) return;
    draggedNode.x = clamp(start.x + deltaX, 16, 2400);
    draggedNode.y = clamp(start.y + deltaY, 16, 2400);
    draggedEl.style.left = `${draggedNode.x}px`;
    draggedEl.style.top = `${draggedNode.y}px`;
  });
  renderPlannerLinks();
});

document.addEventListener("pointerup", () => {
  if (!plannerDragState) return;
  const nodeEl = elements.plannerNodesLayer?.querySelector(`[data-node-id="${plannerDragState.nodeId}"]`);
  nodeEl?.classList.remove("is-dragging");
  plannerDragState = null;
  persistDraftProject();
});

elements.addRow.addEventListener("click", () => {
  createGroup({ name: "New kit group" });
  recalculate();
  elements.groupList.lastElementChild?.querySelector(".group-name")?.focus();
});

elements.reset.addEventListener("click", blankProject);
elements.projectDate.addEventListener("input", persistDraftProject);
elements.projectTitle.addEventListener("input", persistDraftProject);
elements.venueName.addEventListener("input", persistDraftProject);
elements.powerFactor.addEventListener("input", recalculate);
elements.powerFactor.addEventListener("blur", () => {
  elements.powerFactor.value = formatPowerFactor(elements.powerFactor.value || 1);
  recalculate();
});
elements.powerFactor.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    elements.powerFactor.value = formatPowerFactor(elements.powerFactor.value || 1);
    recalculate();
  }
});
elements.loadGroupsTab.addEventListener("click", () => setActiveView("load-groups"));
elements.distroTab.addEventListener("click", () => setActiveView("distro"));
elements.powerPlanTab.addEventListener("click", () => setActiveView("power-plan"));
elements.powerPlanExportTab?.addEventListener("click", () => setActiveView("power-plan-export"));
elements.powerPlanExportRotate?.addEventListener("click", () => {
  powerPlanExportOrientation = powerPlanExportOrientation === "stage" ? "tree" : "stage";
  elements.powerPlanExportRotate.textContent = powerPlanExportOrientation === "tree"
    ? "Show stage layout"
    : "Rotate diagram";
  renderPowerPlanExport();
});
elements.addDistro.addEventListener("click", () => openDistroEditor());
elements.plannerSmartBalance?.addEventListener("click", smartBalancePowerPlan);
elements.save.addEventListener("click", saveCurrentProject);
elements.load.addEventListener("click", () => { openLoadDialog(); });
elements.exportPdf.addEventListener("click", exportPdf);
elements.closeLoadDialog.addEventListener("click", closeLoadDialog);
elements.closeDistroDialog.addEventListener("click", closeDistroEditor);
elements.cancelDistroEdit.addEventListener("click", closeDistroEditor);
elements.addDistroOutput.addEventListener("click", () => {
  createDistroEditorOutput(elements.distroEditorOutputs, { qty: 1, supply: "" });
  updateDistroEditorPreview();
});
elements.saveDistro.addEventListener("click", () => {
  const distro = readDistroEditor();
  const normalized = {
    id: distro.id,
    inputSupply: distro.inputSupply,
    imageUrl: distro.imageUrl,
    outputs: distro.outputs,
    name: buildDistroName(distro.inputSupply, distro.outputs)
  };
  const existing = Array.from(elements.distroList.querySelectorAll(".distro-card")).find((card) => card.dataset.distroId === normalized.id);
  if (existing) {
    updateDistroCard(existing, normalized);
  } else {
    createDistro(normalized);
  }
  persistDistrosState();
  recalculate();
  closeDistroEditor();
});
elements.distroDialog.addEventListener("click", (event) => {
  if (event.target.matches("[data-close-distro]")) closeDistroEditor();
});
elements.loadDialog.addEventListener("click", (event) => {
  if (event.target.matches("[data-close-load]")) closeLoadDialog();
});
elements.savedProjectList.addEventListener("click", (event) => {
  const deleteButton = event.target.closest(".saved-project-delete");
  if (deleteButton) {
    deleteSavedProject(deleteButton.dataset.deleteProject);
    return;
  }
  const button = event.target.closest(".saved-project-button");
  if (button) loadSavedProject(button.dataset.projectId);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!elements.loadDialog.hidden) closeLoadDialog();
    if (elements.distroDialog && !elements.distroDialog.hidden) closeDistroEditor();
  }
});
document.addEventListener("mouseover", (event) => {
  const link = event.target.closest?.(".price-tooltip");
  if (link) showFloatingTooltip(link);
});
document.addEventListener("mouseout", (event) => {
  const link = event.target.closest?.(".price-tooltip");
  if (link && !link.contains(event.relatedTarget)) hideFloatingTooltip();
});
document.addEventListener("focusin", (event) => {
  const link = event.target.closest?.(".price-tooltip");
  if (link) showFloatingTooltip(link);
});
document.addEventListener("focusout", (event) => {
  if (event.target.closest?.(".price-tooltip")) hideFloatingTooltip();
});
window.addEventListener("scroll", hideFloatingTooltip, { passive: true });
window.addEventListener("resize", hideFloatingTooltip);
async function bootstrapApp() {
  await hydrateAppState();
  renderSavedProjects();

  if (appState.draft && typeof appState.draft === "object") {
    applyProject(appState.draft);
  } else {
    blankProject();
  }
  setActiveView("load-groups");
}

bootstrapApp();
