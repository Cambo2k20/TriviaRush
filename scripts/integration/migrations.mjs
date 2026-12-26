function validTimestamp(version) {
  const iso = version.replace(/(....)(..)(..)(..)(..)(..)/, "$1-$2-$3T$4:$5:$6.000Z");
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString() === iso;
}

// Keys are paths relative to supabase/migrations. Values are Git blob IDs.
export function checkMigrations(base, current) {
  const errors = [];
  const versions = new Map();
  let latest = "";

  for (const [name, sha] of base) {
    if (current.get(name) !== sha) {
      errors.push(`Published migration ${name} was ${current.has(name) ? "modified" : "removed"}. Restore it and add a forward migration.`);
    }
    const version = /^(\d{14})_/.exec(name)?.[1];
    if (!version) continue;
    versions.set(version, name);
    if (version > latest) latest = version;
  }

  for (const name of current.keys()) {
    if (base.has(name)) continue;
    const version = /^(\d{14})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/.exec(name)?.[1];
    if (!version || !validTimestamp(version)) {
      errors.push(`Invalid migration ${name}. Use YYYYMMDDHHMMSS_lower_case_name.sql with a valid UTC timestamp.`);
    } else if (versions.has(version)) {
      errors.push(`Duplicate migration version ${version} in ${versions.get(version)} and ${name}.`);
    } else {
      versions.set(version, name);
      if (version < latest) errors.push(`Migration ${name} must follow the latest published version ${latest}.`);
    }
  }
  return errors;
}
