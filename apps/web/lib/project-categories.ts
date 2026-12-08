import type {Item} from './api';

const defaultCategories = [
  'Books Edition',
  'Business Plan',
  'Programming Codes',
  'AI Contents',
  'AI Agent Automation',
];

export const allConceptsLabel = 'All Concepts';

export function projectCategoryKey(label: string) {
  return label.trim().toLowerCase();
}

export function projectCategories(items: Pick<Item, 'type' | 'label'>[]) {
  const builtIn = new Map(defaultCategories.map(label => [projectCategoryKey(label), label]));
  const custom = new Map<string, string>();
  for (const item of items) {
    if (item.type !== 'projects') continue;
    const key = projectCategoryKey(item.label);
    if (key && !builtIn.has(key) && !custom.has(key)) custom.set(key, item.label.trim());
  }
  return [...builtIn, ...[...custom].sort(([, a], [, b]) => a.localeCompare(b, 'en'))];
}
