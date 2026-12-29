import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Written by hand rather than generated: composite tenant foreign keys, CHECK constraints and the
 * generated `active_key` columns cannot be expressed through entity decorators.
 *
 * Composite keys such as (organization_id, farm_id) -> farms(organization_id, id) make it impossible to
 * link rows of two tenants even if an application check were forgotten.
 *
 * MySQL commits DDL statement by statement. IF NOT EXISTS makes the migration safe to run again if the
 * process was killed half-way.
 */
const METRICS = `ENUM('soil_moisture','air_temperature','air_humidity','water_flow','reservoir_level')`;
const SEVERITY = `ENUM('info','warning','critical')`;
const STAMPS = `
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)`;
const OPTS = `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

export class InitialSchema1766966400000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS organizations (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      archived_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_organizations_name (name)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NULL,
      email VARCHAR(190) NOT NULL,
      full_name VARCHAR(120) NOT NULL,
      role ENUM('platform_admin','farm_manager','operator') NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      failed_logins INT NOT NULL DEFAULT 0,
      locked_until DATETIME(3) NULL,
      last_login_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_users_email (email),
      KEY ix_users_org (organization_id),
      CONSTRAINT fk_users_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
      CONSTRAINT ck_users_role_org CHECK ((role = 'platform_admin') = (organization_id IS NULL))) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS sessions (
      id CHAR(36) PRIMARY KEY,
      family_id CHAR(36) NOT NULL,
      user_id INT UNSIGNED NOT NULL,
      token_hash CHAR(64) NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      rotated_at DATETIME(3) NULL,
      revoked_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL,
      UNIQUE KEY uq_sessions_token (token_hash),
      KEY ix_sessions_family (family_id),
      KEY ix_sessions_expiry (expires_at),
      CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS farms (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      location VARCHAR(190) NOT NULL,
      latitude DECIMAL(9,6) NULL,
      longitude DECIMAL(9,6) NULL,
      archived_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_farms_tenant (organization_id, id),
      UNIQUE KEY uq_farms_name (organization_id, name),
      CONSTRAINT fk_farms_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
      CONSTRAINT ck_farms_lat CHECK (latitude BETWEEN -90 AND 90),
      CONSTRAINT ck_farms_lng CHECK (longitude BETWEEN -180 AND 180)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS crops (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      name VARCHAR(80) NOT NULL,
      variety VARCHAR(80) NULL,
      moisture_min DECIMAL(5,2) NOT NULL,
      moisture_max DECIMAL(5,2) NOT NULL,
      root_depth_cm SMALLINT UNSIGNED NOT NULL,
      archived_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_crops_tenant (organization_id, id),
      CONSTRAINT fk_crops_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
      CONSTRAINT ck_crops_band CHECK (moisture_min >= 0 AND moisture_min < moisture_max AND moisture_max <= 100)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS zones (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      farm_id INT UNSIGNED NOT NULL,
      crop_id INT UNSIGNED NULL,
      name VARCHAR(120) NOT NULL,
      area_m2 DECIMAL(10,2) NOT NULL,
      soil_type ENUM('sandy','loamy','clay','silty') NOT NULL,
      irrigation_efficiency DECIMAL(3,2) NOT NULL DEFAULT 0.85,
      baseline_l_m2_day DECIMAL(6,2) NOT NULL,
      archived_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_zones_tenant (organization_id, id),
      UNIQUE KEY uq_zones_name (farm_id, name),
      KEY ix_zones_farm (organization_id, farm_id),
      KEY ix_zones_crop (organization_id, crop_id),
      CONSTRAINT fk_zones_farm FOREIGN KEY (organization_id, farm_id) REFERENCES farms(organization_id, id),
      CONSTRAINT fk_zones_crop FOREIGN KEY (organization_id, crop_id) REFERENCES crops(organization_id, id),
      CONSTRAINT ck_zones_area CHECK (area_m2 > 0),
      CONSTRAINT ck_zones_efficiency CHECK (irrigation_efficiency BETWEEN 0.3 AND 1)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS devices (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      zone_id INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      serial VARCHAR(64) NOT NULL,
      metric ${METRICS} NOT NULL,
      reporting_interval_sec INT UNSIGNED NOT NULL,
      offline_after_sec INT UNSIGNED NOT NULL,
      is_enabled TINYINT(1) NOT NULL DEFAULT 1,
      simulation_mode ENUM('normal','abnormal_low','abnormal_high','disconnected') NOT NULL DEFAULT 'normal',
      status ENUM('unknown','online','offline') NOT NULL DEFAULT 'unknown',
      last_seen_at DATETIME(3) NULL,
      last_reading_value DECIMAL(10,3) NULL,
      last_reading_at DATETIME(3) NULL,
      archived_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_devices_tenant (organization_id, id),
      UNIQUE KEY uq_devices_serial (organization_id, serial),
      KEY ix_devices_zone (organization_id, zone_id),
      KEY ix_devices_liveness (status, last_seen_at),
      CONSTRAINT fk_devices_zone FOREIGN KEY (organization_id, zone_id) REFERENCES zones(organization_id, id),
      CONSTRAINT ck_devices_offline CHECK (offline_after_sec > reporting_interval_sec)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS ingestion_keys (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      name VARCHAR(80) NOT NULL,
      prefix VARCHAR(16) NOT NULL,
      key_hash CHAR(64) NOT NULL,
      last_used_at DATETIME(3) NULL,
      revoked_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_ingestion_keys_hash (key_hash),
      KEY ix_ingestion_keys_org (organization_id),
      CONSTRAINT fk_ingestion_keys_org FOREIGN KEY (organization_id) REFERENCES organizations(id)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS readings (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      device_id INT UNSIGNED NOT NULL,
      zone_id INT UNSIGNED NOT NULL,
      metric ${METRICS} NOT NULL,
      value DECIMAL(10,3) NOT NULL,
      recorded_at DATETIME(3) NOT NULL,
      received_at DATETIME(3) NOT NULL,
      is_late TINYINT(1) NOT NULL DEFAULT 0,
      batch_id CHAR(36) NULL,
      UNIQUE KEY uq_readings_device_time (device_id, recorded_at),
      KEY ix_readings_zone_metric_time (zone_id, metric, recorded_at, value),
      KEY ix_readings_org_time (organization_id, recorded_at),
      CONSTRAINT fk_readings_device FOREIGN KEY (organization_id, device_id) REFERENCES devices(organization_id, id),
      CONSTRAINT fk_readings_zone FOREIGN KEY (organization_id, zone_id) REFERENCES zones(organization_id, id)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS ingestion_rejections (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      serial VARCHAR(64) NOT NULL,
      reason VARCHAR(40) NOT NULL,
      detail VARCHAR(255) NOT NULL,
      received_at DATETIME(3) NOT NULL,
      KEY ix_rejections_org_time (organization_id, received_at),
      CONSTRAINT fk_rejections_org FOREIGN KEY (organization_id) REFERENCES organizations(id)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS rules (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      farm_id INT UNSIGNED NULL,
      zone_id INT UNSIGNED NULL,
      name VARCHAR(120) NOT NULL,
      metric ${METRICS} NULL,
      rule_condition ENUM('below','above','outside_range','no_data') NOT NULL,
      threshold_min DECIMAL(10,3) NULL,
      threshold_max DECIMAL(10,3) NULL,
      no_data_after_sec INT UNSIGNED NULL,
      severity ${SEVERITY} NOT NULL,
      cooldown_sec INT UNSIGNED NOT NULL,
      escalate_after_sec INT UNSIGNED NULL,
      auto_resolve TINYINT(1) NOT NULL DEFAULT 0,
      is_enabled TINYINT(1) NOT NULL DEFAULT 1,
      archived_at DATETIME(3) NULL, ${STAMPS},
      UNIQUE KEY uq_rules_tenant (organization_id, id),
      KEY ix_rules_lookup (organization_id, is_enabled, metric),
      CONSTRAINT fk_rules_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
      CONSTRAINT fk_rules_farm FOREIGN KEY (organization_id, farm_id) REFERENCES farms(organization_id, id),
      CONSTRAINT fk_rules_zone FOREIGN KEY (organization_id, zone_id) REFERENCES zones(organization_id, id),
      CONSTRAINT ck_rules_shape CHECK (
        (rule_condition = 'below' AND metric IS NOT NULL AND threshold_min IS NOT NULL) OR
        (rule_condition = 'above' AND metric IS NOT NULL AND threshold_max IS NOT NULL) OR
        (rule_condition = 'outside_range' AND metric IS NOT NULL AND threshold_min < threshold_max) OR
        (rule_condition = 'no_data' AND no_data_after_sec IS NOT NULL))) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS incidents (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      rule_id INT UNSIGNED NOT NULL,
      device_id INT UNSIGNED NOT NULL,
      zone_id INT UNSIGNED NOT NULL,
      title VARCHAR(255) NOT NULL,
      description VARCHAR(500) NOT NULL,
      metric ${METRICS} NOT NULL,
      severity ${SEVERITY} NOT NULL,
      status ENUM('open','acknowledged','resolved') NOT NULL DEFAULT 'open',
      trigger_value DECIMAL(10,3) NULL,
      latest_value DECIMAL(10,3) NULL,
      occurrence_count INT UNSIGNED NOT NULL DEFAULT 1,
      suppressed_count INT UNSIGNED NOT NULL DEFAULT 0,
      opened_at DATETIME(3) NOT NULL,
      breach_since DATETIME(3) NOT NULL,
      last_breach_at DATETIME(3) NOT NULL,
      last_notified_at DATETIME(3) NOT NULL,
      condition_cleared_at DATETIME(3) NULL,
      escalated_at DATETIME(3) NULL,
      acknowledged_at DATETIME(3) NULL,
      assignee_id INT UNSIGNED NULL,
      resolved_at DATETIME(3) NULL,
      resolution_note VARCHAR(1000) NULL,
      active_key VARCHAR(32) GENERATED ALWAYS AS
        (IF(status = 'resolved', NULL, CONCAT(rule_id, ':', device_id))) STORED,
      ${STAMPS},
      UNIQUE KEY uq_incidents_active (active_key),
      KEY ix_incidents_org_status (organization_id, status, opened_at),
      KEY ix_incidents_cooldown (rule_id, device_id, resolved_at),
      KEY ix_incidents_zone (organization_id, zone_id),
      CONSTRAINT fk_incidents_rule FOREIGN KEY (organization_id, rule_id) REFERENCES rules(organization_id, id),
      CONSTRAINT fk_incidents_device FOREIGN KEY (organization_id, device_id) REFERENCES devices(organization_id, id),
      CONSTRAINT fk_incidents_zone FOREIGN KEY (organization_id, zone_id) REFERENCES zones(organization_id, id),
      CONSTRAINT fk_incidents_assignee FOREIGN KEY (assignee_id) REFERENCES users(id),
      CONSTRAINT ck_incidents_resolved CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS incident_events (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      incident_id INT UNSIGNED NOT NULL,
      type ENUM('opened','reminder','escalated','acknowledged','assigned','commented','condition_cleared','resolved') NOT NULL,
      actor_id INT UNSIGNED NULL,
      message VARCHAR(1000) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      KEY ix_incident_events_incident (incident_id, id),
      CONSTRAINT fk_incident_events_incident FOREIGN KEY (incident_id) REFERENCES incidents(id),
      CONSTRAINT fk_incident_events_actor FOREIGN KEY (actor_id) REFERENCES users(id)) ${OPTS}`);

    await q.query(`CREATE TABLE IF NOT EXISTS recommendations (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NOT NULL,
      zone_id INT UNSIGNED NOT NULL,
      type ENUM('irrigate','hold_irrigation','shift_irrigation','refill_reservoir','inspect_flow','restore_sensor') NOT NULL,
      priority ENUM('low','medium','high') NOT NULL,
      title VARCHAR(190) NOT NULL,
      reason VARCHAR(1000) NOT NULL,
      suggested_action VARCHAR(1000) NOT NULL,
      suggested_volume_l DECIMAL(12,1) NULL,
      evidence JSON NOT NULL,
      status ENUM('active','accepted','dismissed','expired') NOT NULL DEFAULT 'active',
      decided_by INT UNSIGNED NULL,
      decided_at DATETIME(3) NULL,
      active_key VARCHAR(40) GENERATED ALWAYS AS
        (IF(status = 'active', CONCAT(zone_id, ':', type), NULL)) STORED,
      ${STAMPS},
      UNIQUE KEY uq_recommendations_active (active_key),
      KEY ix_recommendations_org (organization_id, status, created_at),
      KEY ix_recommendations_decided (zone_id, type, decided_at),
      CONSTRAINT fk_recommendations_zone FOREIGN KEY (organization_id, zone_id) REFERENCES zones(organization_id, id),
      CONSTRAINT fk_recommendations_user FOREIGN KEY (decided_by) REFERENCES users(id)) ${OPTS}`);

    // No foreign keys on purpose: an audit entry must never block, or vanish with, what it describes.
    await q.query(`CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT UNSIGNED NULL,
      actor_id INT UNSIGNED NULL,
      actor_label VARCHAR(190) NOT NULL,
      action VARCHAR(60) NOT NULL,
      resource_type VARCHAR(40) NOT NULL,
      resource_id VARCHAR(40) NULL,
      details JSON NULL,
      request_id VARCHAR(64) NULL,
      created_at DATETIME(3) NOT NULL,
      KEY ix_audit_org_time (organization_id, created_at),
      KEY ix_audit_resource (resource_type, resource_id)) ${OPTS}`);
  }

  async down(q: QueryRunner): Promise<void> {
    const tables = [
      'audit_logs',
      'recommendations',
      'incident_events',
      'incidents',
      'rules',
      'ingestion_rejections',
      'readings',
      'ingestion_keys',
      'devices',
      'zones',
      'crops',
      'farms',
      'sessions',
      'users',
      'organizations',
    ];
    for (const table of tables) await q.query(`DROP TABLE IF EXISTS ${table}`);
  }
}
