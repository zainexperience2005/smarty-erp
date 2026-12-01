import type { ComponentProps } from "react";
import { SelectInput, type Option } from "../kit/fields";
import type { Project } from "../lib/types";

export function ProjectSelect({ projects, value, ...props }: Omit<ComponentProps<typeof SelectInput>, "options" | "value"> & {
  projects: Project[];
  value: string;
}) {
  const options: Option[] = [["", "No project"], ...projects.map(({ name }): Option => [name, name])];
  if (value && !projects.some(({ name }) => name === value)) options.push([value, value]);
  return <SelectInput {...props} value={value} options={options} />;
}
