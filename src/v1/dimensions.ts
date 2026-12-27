// The fields of a line that name its dimensions, in every object that has lines.

/** The dimensions that are read as tracking. */
export const TRACKED = {
  department: 'dimensions.department.key',
  location: 'dimensions.location.key',
  class: 'dimensions.class.key',
  project: 'dimensions.project.key',
} as const;

export const DIMENSIONS = {
  ...TRACKED,
  item: 'dimensions.item.key',
} as const;
