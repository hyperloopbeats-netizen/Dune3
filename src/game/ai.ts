import { COMBAT_PROFILES, FLAG_CAPTURE_POINTS, KILL_POINTS, computeEffectiveAimAccuracy, type CombatUnit } from './combat';
import {
  createVehicleState,
  flipVehicleRight,
  stepVehiclePhysics,
  type VehicleState,
} from './physics';
import { getBattleSpawnPoints, sampleTerrain, type TerrainData } from './terrain';
import type {
  AiRivalSnapshot,
  CombatAiMode,
  CtfSnapshot,
  InputState,
  PowerWeaponType,
  StationSnapshot,
  TeamId,
  TeamRole,
  WeatherState,
} from './types';

export type AiStrategy = 'charge' | 'attack' | 'long_route' | 'direct';

export interface AiRivalState {
  id: number;
  team: TeamId;
  name: string;
  colorHex: string;
  hexNum: number;
  secondaryHex: number;
  accentHex: number;
  camoPattern: number;
  tracerHex: string;
  tracerNum: number;
  weapon: PowerWeaponType;
  vehicle: VehicleState;
  waypointIdx: number;
  laneOffset: number;
  stuckTimer: number;
  flipTimer: number;
  targetSpeed: number;
  braking: boolean;
  aiMode: CombatAiMode;
  role: TeamRole;
  roleTimer: number;
  strategy: AiStrategy;
  routeSide: number;
  flankDir: number;
  flankTimer: number;
}

const RIVAL_SPECS = [
  // Alpha teammates (ids 1..3)
  { id: 1, targetSpeed: 31, laneOffset: -4.2, initialRole: 'runner' as TeamRole },
  { id: 2, targetSpeed: 32, laneOffset: 4.0, initialRole: 'cover' as TeamRole },
  { id: 3, targetSpeed: 30, laneOffset: -0.6, initialRole: 'roam' as TeamRole },
  // Bravo opponents (ids 4..7)
  { id: 4, targetSpeed: 32, laneOffset: -4.8, initialRole: 'runner' as TeamRole },
  { id: 5, targetSpeed: 33, laneOffset: 3.4, initialRole: 'cover' as TeamRole },
  { id: 6, targetSpeed: 31, laneOffset: -1.2, initialRole: 'roam' as TeamRole },
  { id: 7, targetSpeed: 30, laneOffset: 4.6, initialRole: 'roam' as TeamRole },
];

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function createAiRivals(terrain: TerrainData): AiRivalState[] {
  const spawns = getBattleSpawnPoints(terrain);
  return RIVAL_SPECS.map((spec, idx) => {
    const profile = COMBAT_PROFILES[idx + 1];
    const spawn = spawns[idx + 1] ?? { x: (idx - 1) * 45, z: 50, yaw: Math.PI };
    const vehicle = createVehicleState(terrain);
    const s = sampleTerrain(terrain, spawn.x, spawn.z);
    vehicle.posX = spawn.x;
    vehicle.posZ = spawn.z;
    vehicle.posY = s.height + 1.25;
    vehicle.yaw = spawn.yaw;
    return {
      id: profile.id,
      team: profile.team,
      name: profile.name,
      colorHex: profile.colorHex,
      hexNum: profile.liveryNum,
      secondaryHex: profile.secondaryHex,
      accentHex: profile.accentHex,
      camoPattern: profile.camoPattern,
      tracerHex: profile.tracerHex,
      tracerNum: profile.tracerNum,
      weapon: profile.weapon,
      vehicle,
      waypointIdx: idx,
      laneOffset: spec.laneOffset,
      stuckTimer: 0,
      flipTimer: 0,
      targetSpeed: spec.targetSpeed,
      braking: false,
      aiMode: spec.initialRole === 'runner' ? 'fetch_flag' : spec.initialRole === 'cover' ? 'escort' : 'attack',
      role: spec.initialRole,
      roleTimer: 12 + idx * 2.5,
      strategy: spec.initialRole === 'runner' ? 'long_route' : idx % 2 === 0 ? 'charge' : 'attack',
      routeSide: idx % 2 === 0 ? 1 : -1,
      flankDir: idx % 2 === 0 ? 1 : -1,
      flankTimer: 3 + idx * 1.4,
    };
  });
}

export function placeVehicleAtSpawn(
  vehicle: VehicleState,
  terrain: TerrainData,
  spawnIndex: number,
): void {
  const spawns = getBattleSpawnPoints(terrain);
  const sp = spawns[spawnIndex % spawns.length];
  const s = sampleTerrain(terrain, sp.x, sp.z);
  vehicle.posX = sp.x;
  vehicle.posZ = sp.z;
  vehicle.posY = s.height + 1.3;
  vehicle.velX = 0;
  vehicle.velY = 0;
  vehicle.velZ = 0;
  vehicle.yaw = sp.yaw;
  vehicle.yawVel = 0;
  vehicle.pitch = 0;
  vehicle.pitchVel = 0;
  vehicle.roll = 0;
  vehicle.rollVel = 0;
  vehicle.inverted = false;
  vehicle.rollDeg = 0;
  vehicle.cageScrape = 0;
  vehicle.rockHit = 0;
  vehicle.airHeight = 0;
  vehicle.airborne = false;
  vehicle.wasAirborne = false;
  vehicle.landingImpact = 0;
}

/**
 * Coordinates dynamic team roles for both Alpha & Bravo every tick:
 * - Always 1 runner pursuing/carrying the enemy flag
 * - Always 1 cover escorting the active runner
 * - Remaining teammates (2 on Bravo, 1-2 on Alpha alongside player) roam/interchange
 * Roles dynamically rotate when timers expire, runners die, or HP drops critically low.
 */
export function assignTeamRoles(
  rivals: AiRivalState[],
  combatUnits?: CombatUnit[],
  ctf?: CtfSnapshot,
  dt = 0,
): void {
  for (const r of rivals) {
    r.roleTimer -= dt;
  }

  const teams: TeamId[] = ['alpha', 'bravo'];
  for (const team of teams) {
    const members = rivals.filter((r) => {
      if (r.team !== team) return false;
      const u = combatUnits?.[r.id];
      return !u || u.alive;
    });
    if (members.length === 0) continue;

    const enemyFlag = team === 'alpha' ? ctf?.bravoFieldFlag : ctf?.alphaFieldFlag;
    const playerIsCarrier =
      team === 'alpha' && enemyFlag?.state === 'carried' && enemyFlag.carrierId === 0;
    const carrierBot =
      enemyFlag?.state === 'carried' && enemyFlag.carrierTeam === team && enemyFlag.carrierId !== 0
        ? members.find((m) => m.id === enemyFlag.carrierId) ?? null
        : null;

    let runnerBot: AiRivalState | null = null;
    if (!playerIsCarrier) {
      if (carrierBot) {
        runnerBot = carrierBot;
      } else {
        const currentRunner = members.find((m) => m.role === 'runner');
        const currentUnit = currentRunner && combatUnits ? combatUnits[currentRunner.id] : undefined;
        const currentLowHp = currentUnit ? currentUnit.hp < currentUnit.maxHp * 0.25 : false;
        if (currentRunner && currentRunner.roleTimer > 0 && !currentLowHp) {
          runnerBot = currentRunner;
        } else {
          // Rotate runner role to next healthy bot so roles constantly interchange
          const pool = members.filter((m) => m !== currentRunner);
          const candidates = pool.length > 0 ? pool : members;
          candidates.sort((a, b) => {
            const ha = combatUnits?.[a.id]?.hp ?? 400;
            const hb = combatUnits?.[b.id]?.hp ?? 400;
            return hb - ha;
          });
          runnerBot = candidates[0];
          runnerBot.roleTimer = 14 + Math.random() * 8;
          runnerBot.routeSide = Math.random() < 0.5 ? -1 : 1;
          runnerBot.strategy = Math.random() < 0.5 ? 'long_route' : 'charge';
        }
      }
    }

    // Choose cover escort closest to the active runner (either player carrying flag or runnerBot)
    const runnerX = playerIsCarrier
      ? combatUnits?.[0]?.vehicle.posX ?? 0
      : runnerBot?.vehicle.posX ?? 0;
    const runnerZ = playerIsCarrier
      ? combatUnits?.[0]?.vehicle.posZ ?? 0
      : runnerBot?.vehicle.posZ ?? 0;

    const remaining = members.filter((m) => m !== runnerBot);
    let coverBot: AiRivalState | null = null;
    if (remaining.length > 0) {
      const existingCover = remaining.find((m) => m.role === 'cover' && m.roleTimer > 0);
      if (existingCover && !playerIsCarrier && !carrierBot) {
        coverBot = existingCover;
      } else {
        remaining.sort((a, b) => {
          const da = Math.hypot(a.vehicle.posX - runnerX, a.vehicle.posZ - runnerZ);
          const db = Math.hypot(b.vehicle.posX - runnerX, b.vehicle.posZ - runnerZ);
          return da - db;
        });
        coverBot = remaining[0];
        if (coverBot.roleTimer <= 0) {
          coverBot.roleTimer = 12 + Math.random() * 8;
        }
      }
    }

    for (const m of members) {
      if (m === runnerBot) {
        m.role = 'runner';
      } else if (m === coverBot) {
        m.role = 'cover';
      } else {
        m.role = 'roam';
        if (m.roleTimer <= 0) {
          m.roleTimer = 10 + Math.random() * 8;
          m.routeSide = -m.routeSide;
          const roll = Math.random();
          m.strategy = roll < 0.34 ? 'charge' : roll < 0.68 ? 'attack' : 'long_route';
        }
      }
      const u = combatUnits?.[m.id];
      if (u) u.role = m.role;
    }

    if (team === 'alpha' && combatUnits?.[0]) {
      combatUnits[0].role = playerIsCarrier ? 'runner' : 'roam';
    }
  }
}

export function stepAiRivals(
  rivals: AiRivalState[],
  terrain: TerrainData,
  weather: WeatherState,
  dt: number,
  combatUnits?: CombatUnit[],
  stations?: StationSnapshot[],
  ctf?: CtfSnapshot,
): void {
  const arenaLimit = Math.min(terrain.playableRadius * 0.86, terrain.halfSize * 0.78);

  // Dynamically assign 1 runner, 1 cover, and roamers for both Alpha and Bravo
  assignTeamRoles(rivals, combatUnits, ctf, dt);

  // Quick lookup of team runners for cover escorts
  const runnerByTeam: Record<TeamId, { x: number; z: number; vx: number; vz: number } | null> = {
    alpha: null,
    bravo: null,
  };
  if (ctf?.bravoFieldFlag.state === 'carried' && ctf.bravoFieldFlag.carrierId === 0 && combatUnits?.[0]) {
    const p = combatUnits[0].vehicle;
    runnerByTeam.alpha = { x: p.posX, z: p.posZ, vx: p.velX, vz: p.velZ };
  }
  for (const r of rivals) {
    if (r.role === 'runner') {
      const u = combatUnits?.[r.id];
      if (!u || u.alive) {
        runnerByTeam[r.team] = { x: r.vehicle.posX, z: r.vehicle.posZ, vx: r.vehicle.velX, vz: r.vehicle.velZ };
      }
    }
  }

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const v = r.vehicle;
    const unit = combatUnits ? combatUnits[r.id] : undefined;

    // Skip physics for wrecked buggies awaiting respawn
    if (unit && !unit.alive) continue;

    // During a super-hit rollover recovery period, let the buggy tumble & coast without throttle
    if (unit && unit.rolloverRecoveryTimer > 0) {
      r.braking = true;
      stepVehiclePhysics(
        v,
        terrain,
        weather,
        { gas: 0, brake: 0.25, left: 0, right: 0, handbrake: 0 },
        dt,
      );
      continue;
    }

    // If driver is temporarily ejected running back, coast to a stop and wait for crew!
    if (unit && unit.crew[0].state !== 'inside') {
      r.aiMode = 'wait_crew';
      r.braking = true;
      stepVehiclePhysics(
        v,
        terrain,
        weather,
        { gas: 0, brake: 0.65, left: 0, right: 0, handbrake: 0.5 },
        dt,
      );
      continue;
    }

    // Flip recovery if upside-down > 2.2s
    if (v.inverted) {
      r.flipTimer += dt;
      if (r.flipTimer > 2.2) {
        flipVehicleRight(v, terrain);
        r.flipTimer = 0;
      }
    } else {
      r.flipTimer = 0;
    }

    // Anti-stuck lunge recovery
    if (v.speedAbs < 1.2) {
      r.stuckTimer += dt;
      if (r.stuckTimer > 2.6) {
        const toCenterYaw = Math.atan2(-v.posX, -v.posZ);
        v.yaw = toCenterYaw + (Math.random() - 0.5) * 0.9;
        v.velX = Math.sin(v.yaw) * 8;
        v.velZ = Math.cos(v.yaw) * 8;
        flipVehicleRight(v, terrain);
        r.stuckTimer = 0;
      }
    } else {
      r.stuckTimer = Math.max(0, r.stuckTimer - dt * 0.5);
    }

    r.flankTimer -= dt;
    if (r.flankTimer <= 0) {
      r.flankDir = -r.flankDir;
      r.flankTimer = 3.2 + Math.random() * 3.8;
    }

    // Pick best ENEMY target (prioritize enemy FLAG CARRIER first, otherwise nearest enemy!)
    let targetUnit: CombatUnit | null = null;
    let nearbyEnemyCount = 0;
    if (combatUnits) {
      let bestScore = Infinity;
      for (const other of combatUnits) {
        if (other.profile.id === r.id || !other.alive) continue;
        if (other.profile.team === r.team) continue;
        const d = Math.hypot(other.vehicle.posX - v.posX, other.vehicle.posZ - v.posZ);
        if (d < 95) nearbyEnemyCount++;
        const carrierBonus = ctf?.carrierId === other.profile.id ? -120 : 0;
        const score = d + carrierBonus;
        if (score < bestScore) {
          bestScore = score;
          targetUnit = other;
        }
      }
    }

    // Compute smart 4v4 Capture the Flag tactical steering point
    let aimX = 0;
    let aimZ = 0;
    let desiredSpeed = r.targetSpeed;
    let wantsPower = false;

    const myBase = r.team === 'alpha' ? ctf?.alphaBase : ctf?.bravoBase;
    const attackFlag = r.team === 'alpha' ? ctf?.bravoFieldFlag : ctf?.alphaFieldFlag;
    const defendFlag = r.team === 'alpha' ? ctf?.alphaFieldFlag : ctf?.bravoFieldFlag;

    const isCarrier =
      (ctf?.alphaFieldFlag.state === 'carried' && ctf.alphaFieldFlag.carrierId === r.id) ||
      (ctf?.bravoFieldFlag.state === 'carried' && ctf.bravoFieldFlag.carrierId === r.id);
    const enemyHasFlag =
      defendFlag?.state === 'carried' && defendFlag.carrierTeam !== null && defendFlag.carrierTeam !== r.team;
    const myHp = unit ? unit.hp : 400;
    const maxHp = unit ? unit.maxHp : 400;
    const hpFrac = myHp / Math.max(1, maxHp);
    const myTier = unit ? unit.weaponTier : 1;
    const lowBoosts = unit ? (unit.gunnerBoostPct < 15 || unit.rocketBoostPct < 15 || unit.speedBoostPct < 15) : false;

    // Helper for wide curved outer flank route to avoid central gunfire / damage
    const flankLaneX = r.routeSide * Math.min(265, terrain.playableRadius * 0.56);
    const pickLongRoutePoint = (destX: number, destZ: number): [number, number] => {
      const distDest = Math.hypot(destX - v.posX, destZ - v.posZ);
      const alreadyOut = Math.abs(v.posX - flankLaneX) < 62;
      if (distDest > 115 && !alreadyOut) {
        const midZ = (v.posZ + destZ) * 0.5;
        return [flankLaneX, midZ];
      }
      return [destX, destZ];
    };

    if (isCarrier && myBase) {
      // Sprint home — take a safe wide flank route when damaged or facing multiple pursuers!
      if ((hpFrac < 0.65 || nearbyEnemyCount >= 2) && Math.hypot(myBase.flagX - v.posX, myBase.flagZ - v.posZ) > 120) {
        r.aiMode = 'long_route';
        const [rx, rz] = pickLongRoutePoint(myBase.flagX, myBase.flagZ);
        aimX = rx;
        aimZ = rz;
      } else {
        r.aiMode = 'return_flag';
        const weave = Math.sin(v.elapsed * 2.2 + r.id) * 6.5;
        aimX = myBase.flagX + weave * Math.min(1, Math.abs(v.posZ - myBase.flagZ) / 30);
        aimZ = myBase.flagZ;
      }
      desiredSpeed = r.targetSpeed * 1.28;
      wantsPower = true;
    } else if (enemyHasFlag && defendFlag && defendFlag.carrierId !== null && (r.role !== 'runner' || Math.hypot(defendFlag.x - v.posX, defendFlag.z - v.posZ) < 150)) {
      // Intercept enemy flag carrier!
      const carrierUnit = combatUnits?.[defendFlag.carrierId];
      r.aiMode = 'intercept';
      aimX = carrierUnit ? carrierUnit.vehicle.posX + carrierUnit.vehicle.velX * 0.5 : defendFlag.x;
      aimZ = carrierUnit ? carrierUnit.vehicle.posZ + carrierUnit.vehicle.velZ * 0.5 : defendFlag.z;
      desiredSpeed = r.targetSpeed * 1.28;
      wantsPower = true;
    } else if (r.role === 'runner' && attackFlag) {
      // Dedicated runner always pushes for the enemy flag (uses long_route when damaged/outnumbered)
      const destX = attackFlag.state === 'home' ? attackFlag.padX : attackFlag.x;
      const destZ = attackFlag.state === 'home' ? attackFlag.padZ : attackFlag.z;
      if ((hpFrac < 0.62 || r.strategy === 'long_route') && Math.hypot(destX - v.posX, destZ - v.posZ) > 130) {
        r.aiMode = 'long_route';
        const [rx, rz] = pickLongRoutePoint(destX, destZ);
        aimX = rx;
        aimZ = rz;
      } else {
        r.aiMode = 'fetch_flag';
        aimX = destX;
        aimZ = destZ;
      }
      desiredSpeed = r.targetSpeed * 1.24;
      wantsPower = !!targetUnit;
    } else if (r.role === 'cover') {
      // Dedicated cover escorts the team's runner and clears nearby attackers!
      const runnerPos = runnerByTeam[r.team];
      if (runnerPos) {
        r.aiMode = 'escort';
        const sideOffset = (r.id % 2 === 0 ? 1 : -1) * 14;
        const backOffset = r.team === 'alpha' ? -12 : 12;
        aimX = runnerPos.x + sideOffset + runnerPos.vx * 0.25;
        aimZ = runnerPos.z + backOffset + runnerPos.vz * 0.25;
        desiredSpeed = r.targetSpeed * 1.18;
        wantsPower = !!targetUnit;
      } else if (attackFlag) {
        r.aiMode = 'fetch_flag';
        aimX = attackFlag.padX;
        aimZ = attackFlag.padZ;
        desiredSpeed = r.targetSpeed * 1.15;
      }
    } else {
      // Roamers interchange: heal when hurt, grab power-ups/upgrades, charge, attack, or take long routes!
      let targetStation: StationSnapshot | null = null;
      if (stations && stations.length > 0) {
        let bestStationScore = -Infinity;
        for (const st of stations) {
          const sd = Math.hypot(st.x - v.posX, st.z - v.posZ);
          let score = -Infinity;
          if (st.type === 'heal' && hpFrac < 0.55 && st.ready && sd < 240) {
            score = 220 - sd * 0.7;
          } else if (st.type.startsWith('power_') && st.ready && lowBoosts && sd < 210) {
            score = 155 - sd * 0.65;
          } else if (st.type === 'upgrade' && st.owner !== r.team && myTier < 3 && sd < 150) {
            score = 130 - sd * 0.7;
          }
          if (score > bestStationScore) {
            bestStationScore = score;
            targetStation = st;
          }
        }
      }

      if (targetStation) {
        r.aiMode = targetStation.type.startsWith('power_')
          ? 'power_up'
          : targetStation.owner === r.team
            ? 'defend'
            : 'capture';
        aimX = targetStation.x;
        aimZ = targetStation.z;
        const distSt = Math.hypot(targetStation.x - v.posX, targetStation.z - v.posZ);
        // Slow down on power-up station pad so the bot stays inside long enough to charge 5–35%!
        desiredSpeed = targetStation.type.startsWith('power_') && distSt < targetStation.radius * 0.85
          ? 2.0
          : r.targetSpeed * 1.14;
        wantsPower = !!targetUnit && Math.hypot(targetUnit.vehicle.posX - v.posX, targetUnit.vehicle.posZ - v.posZ) < 88;
      } else if (targetUnit) {
        const tx = targetUnit.vehicle.posX;
        const tz = targetUnit.vehicle.posZ;
        const dx = tx - v.posX;
        const dz = tz - v.posZ;
        const dist = Math.hypot(dx, dz) || 1;
        const dirX = dx / dist;
        const dirZ = dz / dist;
        const perpX = -dirZ * r.flankDir;
        const perpZ = dirX * r.flankDir;

        if (hpFrac < 0.34 && dist < 78) {
          r.aiMode = 'long_route';
          aimX = v.posX - dirX * 42 + perpX * 48;
          aimZ = v.posZ - dirZ * 42 + perpZ * 48;
          desiredSpeed = r.targetSpeed * 1.2;
          wantsPower = dist > 18 && dist < 80;
        } else if (r.strategy === 'charge' && dist > 16) {
          r.aiMode = 'charge';
          aimX = tx + targetUnit.vehicle.velX * 0.4;
          aimZ = tz + targetUnit.vehicle.velZ * 0.4;
          desiredSpeed = r.targetSpeed * 1.24;
          wantsPower = dist < 96;
        } else if (dist < 46) {
          r.aiMode = 'attack';
          const radialPush = dist < 20 ? -16 : dist > 34 ? 14 : 0;
          aimX = v.posX + perpX * 28 + dirX * radialPush;
          aimZ = v.posZ + perpZ * 28 + dirZ * radialPush;
          desiredSpeed = r.targetSpeed * 0.94;
          wantsPower = dist > 14;
        } else if (r.strategy === 'long_route') {
          r.aiMode = 'long_route';
          const [rx, rz] = pickLongRoutePoint(tx, tz);
          aimX = rx;
          aimZ = rz;
          desiredSpeed = r.targetSpeed * 1.15;
          wantsPower = dist < 100;
        } else {
          r.aiMode = 'flank';
          aimX = tx + perpX * 24 + targetUnit.vehicle.velX * 0.45;
          aimZ = tz + perpZ * 24 + targetUnit.vehicle.velZ * 0.45;
          desiredSpeed = r.targetSpeed * 1.12;
          wantsPower = dist < 90;
        }
      } else if (attackFlag) {
        r.aiMode = 'fetch_flag';
        aimX = attackFlag.padX;
        aimZ = attackFlag.padZ;
      }
    }

    if (unit && wantsPower && unit.powerCooldown <= 0) {
      unit.wantFirePower = true;
    }

    // Keep fight inside the huge open canyon arena perimeter
    const fromCenter = Math.hypot(v.posX, v.posZ);
    if (fromCenter > arenaLimit) {
      aimX *= 0.25;
      aimZ *= 0.25;
    }

    const desiredYaw = Math.atan2(aimX - v.posX, aimZ - v.posZ);
    const angleErr = wrapAngle(desiredYaw - v.yaw);

    // Rock obstacle avoidance steering
    const lookX = v.posX + Math.sin(v.yaw) * 8.0;
    const lookZ = v.posZ + Math.cos(v.yaw) * 8.0;
    let dodge = 0;
    for (let k = 0; k < terrain.rocks.length; k++) {
      const rock = terrain.rocks[k];
      if (rock.scale < 1.1) continue;
      const rx = rock.x - lookX;
      const rz = rock.z - lookZ;
      if (rx * rx + rz * rz < (rock.scale + 2.4) * (rock.scale + 2.4)) {
        const rightX = Math.cos(v.yaw);
        const rightZ = -Math.sin(v.yaw);
        const side = rx * rightX + rz * rightZ;
        dodge = side > 0 ? -0.82 : 0.82;
        break;
      }
    }

    // Separation repulsion from sibling AI buggies so they spread cleanly
    for (let j = 0; j < rivals.length; j++) {
      if (i === j) continue;
      const ox = v.posX - rivals[j].vehicle.posX;
      const oz = v.posZ - rivals[j].vehicle.posZ;
      const d = Math.hypot(ox, oz);
      if (d > 0.1 && d < 9.5) {
        const rightX = Math.cos(v.yaw);
        const rightZ = -Math.sin(v.yaw);
        const side = ox * rightX + oz * rightZ;
        dodge += (side > 0 ? 0.38 : -0.38) * (1 - d / 9.5);
      }
    }

    // Engine damage slightly reduces AI top speed
    const enginePerf = unit ? 0.65 + (unit.parts.engine / 100) * 0.35 : 1;
    const effSpeed = desiredSpeed * enginePerf * (Math.abs(angleErr) > 0.85 ? 0.68 : 1.0);
    const steerCmd = Math.max(-1, Math.min(1, angleErr * 2.25 + dodge));
    const wantsGas =
      desiredSpeed < 3.5 && v.speedAbs < 3.0
        ? 0
        : v.speedFwd < effSpeed
          ? Math.min(1, 0.62 + (effSpeed - v.speedFwd) * 0.08)
          : 0.2;
    const wantsBrake = v.speedFwd > effSpeed + 7 || (desiredSpeed < 3.5 && v.speedAbs > 2.2) ? 0.65 : 0;

    const input: InputState = {
      gas: v.inverted ? 0 : wantsGas,
      brake: wantsBrake,
      left: steerCmd > 0.06 ? Math.min(1, steerCmd) : 0,
      right: steerCmd < -0.06 ? Math.min(1, -steerCmd) : 0,
      handbrake: Math.abs(angleErr) > 1.2 && v.speedAbs > 11 ? 0.72 : 0,
    };
    r.braking = input.brake > 0.1 || input.handbrake > 0.1;

    stepVehiclePhysics(v, terrain, weather, input, dt);
  }
}

function collidePair(a: VehicleState, b: VehicleState): number {
  const minDist = 2.9;
  const dx = b.posX - a.posX;
  const dy = b.posY - a.posY;
  const dz = b.posZ - a.posZ;
  if (Math.abs(dy) > 2.4) return 0;

  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist || distSq < 0.0001) return 0;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const overlap = (minDist - dist) * 0.52;

  a.posX -= nx * overlap;
  a.posZ -= nz * overlap;
  b.posX += nx * overlap;
  b.posZ += nz * overlap;

  const rvx = b.velX - a.velX;
  const rvz = b.velZ - a.velZ;
  const relNormal = rvx * nx + rvz * nz;
  if (relNormal > 0) return 0;

  const impulse = -relNormal * 0.92 + 1.8;
  a.velX -= nx * impulse;
  a.velZ -= nz * impulse;
  b.velX += nx * impulse;
  b.velZ += nz * impulse;

  const hitStrength = Math.min(1, impulse / 13.5);
  a.velY += hitStrength * 2.0;
  b.velY += hitStrength * 2.0;
  a.rollVel += (nx * Math.cos(a.yaw) - nz * Math.sin(a.yaw)) * hitStrength * 2.2;
  b.rollVel -= (nx * Math.cos(b.yaw) - nz * Math.sin(b.yaw)) * hitStrength * 2.2;
  a.landingImpact = Math.max(a.landingImpact, hitStrength * 0.85);
  b.landingImpact = Math.max(b.landingImpact, hitStrength * 0.85);
  return hitStrength;
}

/**
 * Resolves elastic + rollover-torque collisions between live buggies.
 */
export function resolveBuggyCollisions(
  player: VehicleState,
  rivals: AiRivalState[],
  combatUnits?: CombatUnit[],
): number {
  let maxPlayerImpact = 0;
  const playerAlive = !combatUnits || combatUnits[0]?.alive !== false;
  for (let i = 0; i < rivals.length; i++) {
    const rAlive = !combatUnits || combatUnits[rivals[i].id]?.alive !== false;
    if (playerAlive && rAlive) {
      const hit = collidePair(player, rivals[i].vehicle);
      if (hit > maxPlayerImpact) maxPlayerImpact = hit;
    }
    if (!rAlive) continue;
    for (let j = i + 1; j < rivals.length; j++) {
      const jAlive = !combatUnits || combatUnits[rivals[j].id]?.alive !== false;
      if (!jAlive) continue;
      collidePair(rivals[i].vehicle, rivals[j].vehicle);
    }
  }
  return maxPlayerImpact;
}

export function snapshotRivals(
  rivals: AiRivalState[],
  combatUnits?: CombatUnit[],
): AiRivalSnapshot[] {
  return rivals.map((r) => {
    const u = combatUnits ? combatUnits[r.id] : undefined;
    const aim = u
      ? computeEffectiveAimAccuracy(u)
      : { accuracyPct: 100 };
    const kills = u?.kills ?? 0;
    const deaths = u?.deaths ?? 0;
    const captures = u?.captures ?? 0;
    return {
      id: r.id,
      name: r.name,
      team: r.team,
      colorHex: r.colorHex,
      tracerHex: r.tracerHex,
      weapon: r.weapon,
      x: r.vehicle.posX,
      z: r.vehicle.posZ,
      yaw: r.vehicle.yaw,
      hp: Math.round(u?.hp ?? 400),
      maxHp: u?.maxHp ?? 400,
      alive: u?.alive ?? true,
      aiMode: r.aiMode,
      role: r.role,
      ejected: u ? u.crew[0].state !== 'inside' || u.crew[1].state !== 'inside' : false,
      weaponTier: u?.weaponTier ?? 1,
      kills,
      deaths,
      captures,
      points: kills * KILL_POINTS + captures * FLAG_CAPTURE_POINTS,
      aimPct: aim.accuracyPct,
      aimPenaltyPct: Math.round(u?.aimPenaltyPct ?? 0),
    };
  });
}
