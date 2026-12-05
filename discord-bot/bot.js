// discord-bot/bot.js
const {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  EmbedBuilder,
  PermissionsBitField,
  AttachmentBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const net = require("net");

// Data files live next to the bot unless AEROBOT_DATA_DIR points elsewhere (used by tests).
const dataDir = process.env.AEROBOT_DATA_DIR || __dirname;
const configPath = path.join(dataDir, "config.json");

// Only ONE copy of the bot may run per token. Two copies both receive every
// button click and race to answer it; the loser gets "Unknown interaction"
// (10062) or "Interaction has already been acknowledged" (40060) and the user
// sees "This interaction failed". A localhost port is the lock: the OS frees it
// automatically when the process dies, so it can never go stale. Connecting to
// it returns the owning PID (used by stop.js and the error message below).
const LOCK_PORT = Number(process.env.AEROBOT_LOCK_PORT) || 47813;

function acquireSingleInstanceLock() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer((sock) => sock.end(String(process.pid)));
    srv.once("error", (err) => (err.code === "EADDRINUSE" ? resolve(null) : reject(err)));
    srv.listen({ port: LOCK_PORT, host: "127.0.0.1", exclusive: true }, () => {
      srv.unref();
      resolve(srv);
    });
  });
}

function readLockOwnerPid() {
  return new Promise((resolve) => {
    const sock = net.connect(LOCK_PORT, "127.0.0.1");
    let buf = "";
    sock.setTimeout(1500, () => sock.destroy());
    sock.on("data", (d) => (buf += d));
    sock.on("close", () => resolve(Number(buf) || null));
    sock.on("error", () => resolve(null));
  });
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    return {
      token: "",
      clientId: "",
      guildId: "",
      verification: {},
      tickets: {},
    };
  }
}

function saveConfig(cfg) {
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), "utf8");
}

// ---------------------------------------------------------------------------
// Scripts panel ("/scripts") + its in-Discord embed maker ("/embedmaker").
// Stored in scripts-panel.json so a posted panel keeps working across restarts
// (button handlers re-read it live, keyed by stable per-script ids).
// ---------------------------------------------------------------------------
const panelPath = path.join(dataDir, "scripts-panel.json");
const PANEL_DEFAULT_COLOR = "5865F2";
const MAX_SCRIPTS = 24; // leaves a row free for the editor-back button in preview

function defaultPanel() {
  return {
    header: {
      title: "Hub Scripts",
      intro: "Click a script below to see everything it can do.",
      color: PANEL_DEFAULT_COLOR,
    },
    scripts: [],
  };
}

function loadPanel() {
  try {
    const p = JSON.parse(fs.readFileSync(panelPath, "utf8"));
    const d = defaultPanel();
    return {
      header: { ...d.header, ...(p.header || {}) },
      scripts: Array.isArray(p.scripts) ? p.scripts : [],
    };
  } catch {
    return defaultPanel();
  }
}

function savePanel(panel) {
  fs.writeFileSync(panelPath, JSON.stringify(panel, null, 2), "utf8");
}

function panelNewId() {
  return Math.random().toString(36).slice(2, 8);
}

function panelColor(hex) {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || "").trim());
  return m ? parseInt(m[1], 16) : 0x5865f2;
}

// Features are stored one per line. A line starting with "# " opens a group
// (a menu tab, e.g. "# Combat"); the lines after it belong to that group.
const MAX_FEATURE_LINES = 300;
const FEATURES_INPUT_MAX = 4000; // Discord's limit for a modal text input

function parseFeatures(raw) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((f) => {
      const t = f.trim();
      if (/^#\s*\S/.test(t)) return `# ${t.replace(/^#\s*/, "")}`.slice(0, 100);
      return t.replace(/^[-*•\s]+/, "").trim().slice(0, 200);
    })
    .filter((f) => f && f !== "#")
    .slice(0, MAX_FEATURE_LINES);
}

const isGroupLine = (f) => f.startsWith("# ");
const featureCount = (features) => (features || []).filter((f) => !isGroupLine(f)).length;

function featureGroups(features) {
  const groups = [];
  let cur = null;
  for (const f of features || []) {
    if (isGroupLine(f)) {
      cur = { name: f.slice(2).trim(), items: [] };
      groups.push(cur);
    } else {
      if (!cur) {
        cur = { name: "Features", items: [] };
        groups.push(cur);
      }
      cur.items.push(f);
    }
  }
  return groups.filter((g) => g.items.length);
}

// The public overview: title/intro + one field per script + a button per script.
// withEditorBack adds a "Back to editor" row (used by the maker's Preview).
function buildPanelOverview(panel, { withEditorBack = false } = {}) {
  const embed = new EmbedBuilder()
    .setTitle(panel.header.title || "Hub Scripts")
    .setColor(panelColor(panel.header.color));

  let desc = panel.header.intro ? `${panel.header.intro}\n\n` : "";
  if (panel.scripts.length === 0) desc += "_No scripts have been added yet._";
  embed.setDescription(desc ? desc.slice(0, 4096) : null);

  for (const s of panel.scripts.slice(0, MAX_SCRIPTS)) {
    const n = featureCount(s.features);
    const value = [s.desc, n ? `${n} features` : ""].filter(Boolean).join("\n") || "-";
    embed.addFields({ name: s.name.slice(0, 256), value: value.slice(0, 1024), inline: true });
  }

  const maxButtons = withEditorBack ? 20 : 25;
  const rows = [];
  let row = new ActionRowBuilder();
  panel.scripts.slice(0, maxButtons).forEach((s, i) => {
    if (i > 0 && i % 5 === 0) {
      rows.push(row);
      row = new ActionRowBuilder();
    }
    row.addComponents(
      new ButtonBuilder().setCustomId(`sv:${s.id}`).setLabel(s.name.slice(0, 80)).setStyle(ButtonStyle.Secondary)
    );
  });
  if (row.components.length) rows.push(row);
  if (withEditorBack) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("em_manage_back").setLabel("Back to editor").setStyle(ButtonStyle.Primary)
      )
    );
  }
  return { embeds: [embed], components: rows };
}

// A single script's feature view (replaces the overview in-place), with a Back button.
function buildScriptFeatures(panel, id) {
  const s = panel.scripts.find((x) => x.id === id);
  if (!s) return buildPanelOverview(panel);
  const title = s.name.slice(0, 256);
  const embed = new EmbedBuilder().setTitle(title).setColor(panelColor(panel.header.color));
  const total = featureCount(s.features);
  const desc = ((s.desc ? `${s.desc}\n\n` : "") + (total ? `**${total} features**` : "_No features listed yet._")).slice(0, 4096);
  embed.setDescription(desc);

  // One field per group, split into continuation fields at Discord's 1024-char
  // field limit, while staying under 25 fields and 6000 chars for the whole embed.
  const SEP = " · ";
  const fields = [];
  for (const g of featureGroups(s.features)) {
    let chunk = [];
    let first = true;
    const flush = () => {
      if (!chunk.length) return;
      const name = (first ? `${g.name} (${g.items.length})` : `${g.name} (cont.)`).slice(0, 256);
      fields.push({ name, value: chunk.join(SEP) });
      first = false;
      chunk = [];
    };
    for (const item of g.items) {
      if (chunk.length && (chunk.join(SEP) + SEP + item).length > 1024) flush();
      chunk.push(item.slice(0, 1024));
    }
    flush();
  }
  let budget = 6000 - title.length - desc.length - 40; // reserve room for a "+N more" note
  let shown = 0;
  let shownItems = 0;
  for (const f of fields) {
    if (shown >= 24 || f.name.length + f.value.length > budget) break;
    embed.addFields(f);
    budget -= f.name.length + f.value.length;
    shownItems += f.value.split(SEP).length;
    shown++;
  }
  if (shown < fields.length) {
    embed.addFields({ name: "More", value: `+${Math.max(0, total - shownItems)} more` });
  }
  const back = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("svback").setLabel("Back to all scripts").setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [back] };
}

// The ephemeral editor shown by /embedmaker.
function buildPanelEditor(panel) {
  const embed = new EmbedBuilder()
    .setTitle("Scripts panel editor")
    .setColor(panelColor(panel.header.color))
    .setDescription(
      `**Title:** ${panel.header.title || "—"}\n` +
        `**Intro:** ${panel.header.intro || "—"}\n` +
        `**Scripts:** ${panel.scripts.length}/${MAX_SCRIPTS}`
    );
  if (panel.scripts.length) {
    embed.addFields({
      name: "Current scripts",
      value: panel.scripts
        .map((s, i) => `${i + 1}. **${s.name}** - ${featureCount(s.features)} feature(s)`)
        .join("\n")
        .slice(0, 1024),
    });
  }
  const hasScripts = panel.scripts.length > 0;
  const full = panel.scripts.length >= MAX_SCRIPTS;
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("em_add").setLabel("Add script").setStyle(ButtonStyle.Success).setDisabled(full),
    new ButtonBuilder().setCustomId("em_edit").setLabel("Edit script").setStyle(ButtonStyle.Primary).setDisabled(!hasScripts),
    new ButtonBuilder().setCustomId("em_remove").setLabel("Remove script").setStyle(ButtonStyle.Danger).setDisabled(!hasScripts)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("em_header").setLabel("Edit title/intro").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("em_preview").setLabel("Preview").setStyle(ButtonStyle.Secondary).setDisabled(!hasScripts),
    new ButtonBuilder().setCustomId("em_post").setLabel("Post to channel").setStyle(ButtonStyle.Success).setDisabled(!hasScripts)
  );
  return { embeds: [embed], components: [row1, row2], flags: MessageFlags.Ephemeral };
}

// Modal for adding/editing a script. Pre-filled when editing.
function buildScriptModal(customId, script) {
  const modal = new ModalBuilder().setCustomId(customId).setTitle(script ? "Edit script" : "Add a script");
  const name = new TextInputBuilder()
    .setCustomId("name")
    .setLabel("Script name")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(80)
    .setRequired(true);
  const desc = new TextInputBuilder()
    .setCustomId("desc")
    .setLabel("Short description")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(300)
    .setRequired(false);
  const features = new TextInputBuilder()
    .setCustomId("features")
    .setLabel("Features: one per line, '# Tab' = group")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(FEATURES_INPUT_MAX)
    .setRequired(false);
  if (script) {
    name.setValue(script.name || "");
    if (script.desc) desc.setValue(script.desc);
    const text = (script.features || []).join("\n");
    if (text.length <= FEATURES_INPUT_MAX) {
      if (text) features.setValue(text);
    } else {
      // Too long for a Discord text box: leave it empty; the submit handler keeps
      // the current list when this field comes back blank (see ":keep" below).
      features.setPlaceholder(
        `Too long to edit here (${featureCount(script.features)} features). Leave blank to keep it.`.slice(0, 100)
      );
      modal.setCustomId(`${customId}:keep`);
    }
  }
  modal.addComponents(
    new ActionRowBuilder().addComponents(name),
    new ActionRowBuilder().addComponents(desc),
    new ActionRowBuilder().addComponents(features)
  );
  return modal;
}

let config = loadConfig();
const token = process.env.DISCORD_BOT_TOKEN || config.token;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.GuildMember],
});

// Setup state caches for interactive wizards
const setupSessions = new Map();
const ticketSetupSessions = new Map();
const updateSecondSessions = new Map();

// Guards against double-clicks creating two tickets / closing one twice.
const ticketsBeingCreated = new Set(); // user ids
const ticketsBeingClosed = new Set(); // channel ids

// Discord error codes that just mean "this click can no longer be answered"
// (it expired, or something else already answered it). Not worth a stack trace.
const STALE_INTERACTION_CODES = new Set([10062, 40060]);

function describeInteraction(interaction) {
  const what = interaction.commandName ? `/${interaction.commandName}` : interaction.customId || `type ${interaction.type}`;
  return `${what} by ${interaction.user?.tag || interaction.user?.id || "unknown"}`;
}

// Last-resort handler for anything a handler throws, so a failed click gets an
// error message instead of Discord's generic "This interaction failed".
async function handleInteractionError(interaction, err) {
  if (STALE_INTERACTION_CODES.has(err?.code)) {
    console.warn(`[AeroBot] Could not answer ${describeInteraction(interaction)}: ${err.message} (code ${err.code}).`);
    return;
  }
  console.error(`[AeroBot] Error handling ${describeInteraction(interaction)}:`, err);
  if (!interaction.isRepliable?.()) return;
  const content = "Something went wrong handling that. Please try again, or contact an administrator if it keeps happening.";
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch {
    // The interaction is gone; nothing more we can do.
  }
}

// Replies when a wizard step is clicked after the bot restarted / session was lost
function expiredSession(interaction) {
  return interaction.update({
    content: "❌ This setup session expired (the bot may have restarted). Please run the command again.",
    components: [],
  });
}

// Catch-up for joins the bot missed. The #verify channel is only visible to the join
// ("unverified") role, and that role is only handed out by guildMemberAdd. Anyone who joined
// while the bot was offline got no role, could never see the Verify button, and the website
// kept telling them they weren't verified. Give every member that has neither role the join
// role, on startup and every 10 minutes.
async function assignMissingJoinRoles() {
  config = loadConfig();
  const joinRoleId = config.verification?.joinRoleId;
  const verifiedRoleId = config.verification?.verifiedRoleId;
  if (!joinRoleId) return;
  for (const guild of client.guilds.cache.values()) {
    if (config.guildId && guild.id !== config.guildId) continue;
    const joinRole = guild.roles.cache.get(joinRoleId);
    if (!joinRole) continue;
    try {
      const members = await guild.members.fetch();
      let fixed = 0;
      for (const member of members.values()) {
        if (member.user.bot) continue;
        if (member.roles.cache.has(joinRoleId)) continue;
        if (verifiedRoleId && member.roles.cache.has(verifiedRoleId)) continue;
        try {
          await member.roles.add(joinRole, "Missed join (bot was offline)");
          fixed += 1;
        } catch (err) {
          console.error(`[AeroBot] Could not give ${joinRole.name} to ${member.user.tag}:`, err.message);
        }
      }
      if (fixed) console.log(`[AeroBot] Catch-up: gave ${joinRole.name} to ${fixed} member(s) who joined while the bot was offline.`);
    } catch (err) {
      console.error("[AeroBot] Catch-up member scan failed:", err.message);
    }
  }
}

client.once("clientReady", () => {
  console.log(`[AeroBot] Logged in as ${client.user.tag}`);
  assignMissingJoinRoles();
  setInterval(assignMissingJoinRoles, 10 * 60 * 1000).unref?.();
});

// ============================================================================
// 1. AUTOROLE & LOGGING ON MEMBER JOIN
// ============================================================================
client.on("guildMemberAdd", async (member) => {
  try {
    config = loadConfig();

    // 1. Assign Join Role
    const joinRoleId = config.verification?.joinRoleId;
    if (joinRoleId) {
      const role = member.guild.roles.cache.get(joinRoleId);
      if (role) {
        await member.roles.add(role);
        console.log(`[AeroBot] Assigned auto-role ${role.name} to ${member.user.tag}`);
      }
    }

    // 2. Post Join Log
    const logsChannelId = config.verification?.logsChannelId;
    if (logsChannelId) {
      const logChannel = member.guild.channels.cache.get(logsChannelId);
      if (logChannel && logChannel.isTextBased()) {
        const createdTimestampSec = Math.floor(member.user.createdTimestamp / 1000);
        const accountAgeDays = Math.floor((Date.now() - member.user.createdTimestamp) / (1000 * 60 * 60 * 24));

        const joinEmbed = new EmbedBuilder()
          .setAuthor({
            name: `${member.user.tag}`,
            iconURL: member.user.displayAvatarURL(),
          })
          .setTitle("📥 Member Joined")
          .setDescription(`${member} has joined the server.`)
          .addFields(
            {
              name: "User ID",
              value: `\`${member.user.id}\``,
              inline: true,
            },
            {
              name: "Account Created",
              value: `<t:${createdTimestampSec}:R> (${accountAgeDays}d ago)`,
              inline: true,
            },
            {
              name: "Member Count",
              value: `**#${member.guild.memberCount}**`,
              inline: true,
            }
          )
          .setColor(0x10b981) // Emerald Green
          .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
          .setTimestamp();

        await logChannel.send({ embeds: [joinEmbed] });
      }
    }
  } catch (err) {
    console.error("[AeroBot] Error on guildMemberAdd:", err);
  }
});

// ============================================================================
// LOGGING ON MEMBER LEAVE
// ============================================================================
client.on("guildMemberRemove", async (member) => {
  try {
    config = loadConfig();
    const logsChannelId = config.verification?.logsChannelId;
    if (!logsChannelId) return;

    const logChannel = member.guild.channels.cache.get(logsChannelId);
    if (logChannel && logChannel.isTextBased()) {
      const joinedTimestampSec = member.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;
      const daysInServer = member.joinedTimestamp
        ? Math.floor((Date.now() - member.joinedTimestamp) / (1000 * 60 * 60 * 24))
        : null;

      const roles = member.roles?.cache
        ?.filter((r) => r.id !== member.guild.id)
        ?.map((r) => `<@&${r.id}>`)
        ?.join(" ") || "None";

      const leaveEmbed = new EmbedBuilder()
        .setAuthor({
          name: `${member.user.tag}`,
          iconURL: member.user.displayAvatarURL(),
        })
        .setTitle("📤 Member Left")
        .setDescription(`**${member.user.tag}** left or was removed from the server.`)
        .addFields(
          {
            name: "User ID",
            value: `\`${member.user.id}\``,
            inline: true,
          },
          {
            name: "Stayed For",
            value: joinedTimestampSec ? `<t:${joinedTimestampSec}:R> (${daysInServer}d)` : "Unknown",
            inline: true,
          },
          {
            name: "Member Count",
            value: `**${member.guild.memberCount}**`,
            inline: true,
          },
          {
            name: "Roles Held",
            value: roles.length > 1024 ? `${roles.substring(0, 1020)}...` : roles,
            inline: false,
          }
        )
        .setColor(0xf43f5e) // Rose Red
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .setTimestamp();

      await logChannel.send({ embeds: [leaveEmbed] });
    }
  } catch (err) {
    console.error("[AeroBot] Error on guildMemberRemove:", err);
  }
});

// ============================================================================
// HELPER: BULK ASSIGN ROLE TO MEMBERS WITHOUT ROLES
// ============================================================================
async function assignRoleToMembersWithoutRoles(interaction, targetRole) {
  const botMember = await interaction.guild.members.fetchMe();
  if (!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
    return interaction.editReply({
      content: "❌ The bot lacks the **Manage Roles** permission. Please grant the bot this permission in server settings and try again.",
      components: [],
    });
  }

  if (targetRole.id === interaction.guild.id) {
    return interaction.editReply({
      content: "❌ You cannot assign the `@everyone` role.",
      components: [],
    });
  }

  if (targetRole.managed) {
    return interaction.editReply({
      content: `❌ The role **${targetRole.name}** is managed by an integration or bot and cannot be assigned manually.`,
      components: [],
    });
  }

  if (targetRole.position >= botMember.roles.highest.position) {
    return interaction.editReply({
      content: `❌ The role **${targetRole.name}** is positioned higher than or equal to my highest role (**${botMember.roles.highest.name}**). Please move my bot role higher in Server Settings > Roles.`,
      components: [],
    });
  }

  await interaction.editReply({
    content: "🔍 Fetching all server members and identifying users without roles...",
    components: [],
  });

  const allMembers = await interaction.guild.members.fetch();
  const noRoleMembers = allMembers.filter(
    (m) => !m.user.bot && m.roles.cache.filter((r) => r.id !== interaction.guild.id).size === 0
  );

  if (noRoleMembers.size === 0) {
    return interaction.editReply({
      content: `✅ All members in **${interaction.guild.name}** already have at least one role assigned. No actions taken.`,
      components: [],
    });
  }

  const total = noRoleMembers.size;
  await interaction.editReply({
    content: `⏳ Found **${total}** member(s) with no roles. Assigning <@&${targetRole.id}>...`,
    components: [],
  });

  let assignedCount = 0;
  let failedCount = 0;

  for (const [, member] of noRoleMembers) {
    try {
      await member.roles.add(targetRole);
      assignedCount++;
    } catch (err) {
      console.error(`[AeroBot] Failed to assign role to ${member.user.tag}:`, err);
      failedCount++;
    }

    if (total > 5) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }

  const embed = new EmbedBuilder()
    .setTitle("Role Update Complete")
    .setColor(0x10b981)
    .setDescription(`Successfully processed role assignment for members without roles.`)
    .addFields(
      { name: "Target Role", value: `<@&${targetRole.id}>`, inline: true },
      { name: "Successfully Assigned", value: `**${assignedCount}** / ${total}`, inline: true },
      { name: "Failed", value: `${failedCount}`, inline: true }
    )
    .setTimestamp();

  return interaction.editReply({
    content: null,
    embeds: [embed],
    components: [],
  });
}

// ============================================================================
// HELPER: TRANSFER MEMBERS FROM ONE ROLE TO ANOTHER ROLE
// ============================================================================
async function transferRoleMembers(interaction, fromRole, toRole, removeOldRole = true) {
  const botMember = await interaction.guild.members.fetchMe();
  if (!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
    return interaction.editReply({
      content: "❌ The bot lacks the **Manage Roles** permission. Please grant the bot this permission in server settings and try again.",
      components: [],
    });
  }

  if (fromRole.id === interaction.guild.id || toRole.id === interaction.guild.id) {
    return interaction.editReply({
      content: "❌ You cannot transfer members to or from the `@everyone` role.",
      components: [],
    });
  }

  if (fromRole.id === toRole.id) {
    return interaction.editReply({
      content: "❌ The source and destination roles must be different.",
      components: [],
    });
  }

  if (toRole.managed) {
    return interaction.editReply({
      content: `❌ The destination role **${toRole.name}** is managed by an integration or bot and cannot be assigned manually.`,
      components: [],
    });
  }

  if (removeOldRole && fromRole.managed) {
    return interaction.editReply({
      content: `❌ The source role **${fromRole.name}** is managed by an integration or bot and cannot be removed.`,
      components: [],
    });
  }

  if (toRole.position >= botMember.roles.highest.position) {
    return interaction.editReply({
      content: `❌ The destination role **${toRole.name}** is positioned higher than or equal to my highest role (**${botMember.roles.highest.name}**). Please move my bot role higher in Server Settings > Roles.`,
      components: [],
    });
  }

  if (removeOldRole && fromRole.position >= botMember.roles.highest.position) {
    return interaction.editReply({
      content: `❌ The source role **${fromRole.name}** is positioned higher than or equal to my highest role (**${botMember.roles.highest.name}**). Please move my bot role higher in Server Settings > Roles.`,
      components: [],
    });
  }

  await interaction.editReply({
    content: `🔍 Scanning server members holding <@&${fromRole.id}>...`,
    components: [],
  });

  const allMembers = await interaction.guild.members.fetch();
  const sourceMembers = allMembers.filter((m) => !m.user.bot && m.roles.cache.has(fromRole.id));

  if (sourceMembers.size === 0) {
    return interaction.editReply({
      content: `⚠️ No human members currently have the role <@&${fromRole.id}>. No actions taken.`,
      components: [],
    });
  }

  const total = sourceMembers.size;
  const actionText = removeOldRole ? "Transferring" : "Copying";
  await interaction.editReply({
    content: `⏳ Found **${total}** member(s) with <@&${fromRole.id}>. ${actionText} to <@&${toRole.id}>...`,
    components: [],
  });

  let transferredCount = 0;
  let failedCount = 0;

  for (const [, member] of sourceMembers) {
    try {
      if (!member.roles.cache.has(toRole.id)) {
        await member.roles.add(toRole);
      }
      if (removeOldRole && member.roles.cache.has(fromRole.id)) {
        await member.roles.remove(fromRole);
      }
      transferredCount++;
    } catch (err) {
      console.error(`[AeroBot] Failed to transfer role for ${member.user.tag}:`, err);
      failedCount++;
    }

    if (total > 5) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }

  const embed = new EmbedBuilder()
    .setTitle("Role Transfer Complete")
    .setColor(0x10b981)
    .setDescription(
      removeOldRole
        ? `Successfully transferred members from <@&${fromRole.id}> to <@&${toRole.id}>.`
        : `Successfully copied members from <@&${fromRole.id}> to <@&${toRole.id}> (kept source role).`
    )
    .addFields(
      { name: "Source Role", value: `<@&${fromRole.id}>`, inline: true },
      { name: "Destination Role", value: `<@&${toRole.id}>`, inline: true },
      { name: "Action Mode", value: removeOldRole ? "Transfer (Removed old role)" : "Copy (Kept old role)", inline: true },
      { name: "Total Members Found", value: `${total}`, inline: true },
      { name: "Successfully Processed", value: `**${transferredCount}** / ${total}`, inline: true },
      { name: "Failed", value: `${failedCount}`, inline: true }
    )
    .setTimestamp();

  return interaction.editReply({
    content: null,
    embeds: [embed],
    components: [],
  });
}

// Posts the public scripts panel into the interaction's channel. Acknowledges
// first (sending can be slow) and reports a missing-permission failure instead
// of leaving the admin with "This interaction failed".
async function postPanelHere(interaction, panel) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await interaction.channel.send(buildPanelOverview(panel));
  } catch (err) {
    console.error("[AeroBot] Failed to post scripts panel:", err);
    return interaction.editReply({
      content: `❌ I couldn't post the panel here (${err.message}). I need View Channel, Send Messages and Embed Links in this channel.`,
    });
  }
  return interaction.editReply({ content: "✅ Scripts panel posted to this channel." });
}

// ============================================================================
// 2. SLASH COMMAND INTERACTIONS
// ============================================================================
client.on("interactionCreate", (interaction) => {
  handleInteraction(interaction).catch((err) => handleInteractionError(interaction, err));
});

async function handleInteraction(interaction) {
  // Check if owner or admin. memberPermissions is always a resolved bitfield;
  // interaction.member.permissions can be a raw string for uncached members.
  const isOwner =
    interaction.guild?.ownerId === interaction.user.id ||
    Boolean(interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator));

  // --------------------------------------------------------------------------
  // /setup (Verification & Join/Leave Logs Wizard)
  // --------------------------------------------------------------------------
  if (interaction.isChatInputCommand() && interaction.commandName === "setup") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can run this setup command.",
        flags: MessageFlags.Ephemeral,
      });
    }

    setupSessions.set(interaction.user.id, { step: 1, data: {} });

    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId("setup_select_verify_channel")
      .setPlaceholder("Select the channel where users will verify")
      .setChannelTypes([ChannelType.GuildText]);

    const row = new ActionRowBuilder().addComponents(channelSelect);

    return interaction.reply({
      content: "**Step 1/4:** Which channel should users verify in?",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  }

  // Step 1 -> Step 2: Verification Channel -> Select Join/Leave Logs Channel
  if (interaction.isChannelSelectMenu() && interaction.customId === "setup_select_verify_channel") {
    const session = setupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    session.data.channelId = interaction.values[0];
    session.step = 2;

    const logsSelect = new ChannelSelectMenuBuilder()
      .setCustomId("setup_select_logs_channel")
      .setPlaceholder("Select channel where member joins and leaves will be logged")
      .setChannelTypes([ChannelType.GuildText]);

    const row = new ActionRowBuilder().addComponents(logsSelect);

    return interaction.update({
      content: `**Step 2/4:** Verification channel set to <#${session.data.channelId}>.\nNow select the channel where **member joins and leaves** should be logged:`,
      components: [row],
    });
  }

  // Step 2 -> Step 3: Logs Channel -> Select Initial Join Role
  if (interaction.isChannelSelectMenu() && interaction.customId === "setup_select_logs_channel") {
    const session = setupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    session.data.logsChannelId = interaction.values[0];
    session.step = 3;

    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId("setup_select_join_role")
      .setPlaceholder("Select role given when users first join");

    const row = new ActionRowBuilder().addComponents(roleSelect);

    return interaction.update({
      content: `**Step 3/4:** Join/Leave logs channel set to <#${session.data.logsChannelId}>.\nNow select the role users should be given when they first join:`,
      components: [row],
    });
  }

  // Step 3 -> Step 4: Join Role -> Select Verified Role
  if (interaction.isRoleSelectMenu() && interaction.customId === "setup_select_join_role") {
    const session = setupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    session.data.joinRoleId = interaction.values[0];
    session.step = 4;

    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId("setup_select_verified_role")
      .setPlaceholder("Select role given after users verify");

    const row = new ActionRowBuilder().addComponents(roleSelect);

    return interaction.update({
      content: `**Step 4/4:** Initial join role set to <@&${session.data.joinRoleId}>.\nNow select the role given to users after they verify:`,
      components: [row],
    });
  }

  // Step 4 (Finalize): Verified Role
  if (interaction.isRoleSelectMenu() && interaction.customId === "setup_select_verified_role") {
    const session = setupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    // Acknowledge immediately: Discord drops interactions not answered within 3s
    await interaction.deferUpdate();

    session.data.verifiedRoleId = interaction.values[0];

    // Save config
    config = loadConfig();
    config.verification = {
      channelId: session.data.channelId,
      logsChannelId: session.data.logsChannelId,
      joinRoleId: session.data.joinRoleId,
      verifiedRoleId: session.data.verifiedRoleId,
    };
    saveConfig(config);
    setupSessions.delete(interaction.user.id);

    // Send verification embed to target channel
    const targetChannel = interaction.guild.channels.cache.get(session.data.channelId);
    if (targetChannel && targetChannel.isTextBased()) {
      const verifyEmbed = new EmbedBuilder()
        .setTitle("Server Verification")
        .setDescription(
          "Click the **Verify** button below to complete verification and gain access to the server."
        )
        .setColor(0x00a2ff);

      const verifyButton = new ButtonBuilder()
        .setCustomId("button_verify_member")
        .setLabel("Verify")
        .setStyle(ButtonStyle.Success);

      const buttonRow = new ActionRowBuilder().addComponents(verifyButton);

      try {
        await targetChannel.send({ embeds: [verifyEmbed], components: [buttonRow] });
      } catch (err) {
        console.error("[AeroBot] Failed to post verification panel:", err);
        return interaction.editReply({
          content: `⚠️ Settings were saved, but I couldn't post the panel in <#${session.data.channelId}>. Give me View Channel + Send Messages + Embed Links there and run \`/setup\` again.`,
          components: [],
        });
      }
    }

    return interaction.editReply({
      content: `Verification & Logging setup complete.\n• Verify Channel: <#${session.data.channelId}>\n• Join/Leave Logs: <#${session.data.logsChannelId}>\n• Initial Join Role: <@&${session.data.joinRoleId}>\n• Verified Role: <@&${session.data.verifiedRoleId}>\nVerification panel posted in <#${session.data.channelId}>.`,
      components: [],
    });
  }

  // --------------------------------------------------------------------------
  // /setuptickets (Tickets Wizard)
  // --------------------------------------------------------------------------
  if (interaction.isChatInputCommand() && interaction.commandName === "setuptickets") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can run this setup command.",
        flags: MessageFlags.Ephemeral,
      });
    }

    ticketSetupSessions.set(interaction.user.id, { step: 1, data: {} });

    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId("tickets_select_panel_channel")
      .setPlaceholder("Select channel where users will create tickets from")
      .setChannelTypes([ChannelType.GuildText]);

    const row = new ActionRowBuilder().addComponents(channelSelect);

    return interaction.reply({
      content: "**Step 1/4:** Which channel should users create tickets from?",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  }

  // Step 1: Panel Channel
  if (interaction.isChannelSelectMenu() && interaction.customId === "tickets_select_panel_channel") {
    const session = ticketSetupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    session.data.panelChannelId = interaction.values[0];
    session.step = 2;

    const categorySelect = new ChannelSelectMenuBuilder()
      .setCustomId("tickets_select_category")
      .setPlaceholder("Select category for active tickets")
      .setChannelTypes([ChannelType.GuildCategory]);

    const row = new ActionRowBuilder().addComponents(categorySelect);

    return interaction.update({
      content: `**Step 2/4:** Ticket creation channel set to <#${session.data.panelChannelId}>.\nNow select the category for active tickets:`,
      components: [row],
    });
  }

  // Step 2: Category
  if (interaction.isChannelSelectMenu() && interaction.customId === "tickets_select_category") {
    const session = ticketSetupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    session.data.categoryId = interaction.values[0];
    session.step = 3;

    const transcriptSelect = new ChannelSelectMenuBuilder()
      .setCustomId("tickets_select_transcript_channel")
      .setPlaceholder("Select channel for ticket transcripts")
      .setChannelTypes([ChannelType.GuildText]);

    const row = new ActionRowBuilder().addComponents(transcriptSelect);

    return interaction.update({
      content: `**Step 3/4:** Active category selected.\nNow select where ticket transcripts should go:`,
      components: [row],
    });
  }

  // Step 3: Transcript Channel
  if (interaction.isChannelSelectMenu() && interaction.customId === "tickets_select_transcript_channel") {
    const session = ticketSetupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    session.data.transcriptChannelId = interaction.values[0];
    session.step = 4;

    const helperRoleSelect = new RoleSelectMenuBuilder()
      .setCustomId("tickets_select_helper_role")
      .setPlaceholder("Select the role for Ticket Helpers / Staff");

    const row = new ActionRowBuilder().addComponents(helperRoleSelect);

    return interaction.update({
      content: `**Step 4/4:** Transcript channel set to <#${session.data.transcriptChannelId}>.\nNow select the Ticket Helper role (staff with access to tickets):`,
      components: [row],
    });
  }

  // Step 4: Helper Role (Finalize Tickets)
  if (interaction.isRoleSelectMenu() && interaction.customId === "tickets_select_helper_role") {
    const session = ticketSetupSessions.get(interaction.user.id);
    if (!session) return expiredSession(interaction);

    // Acknowledge immediately: Discord drops interactions not answered within 3s
    await interaction.deferUpdate();

    session.data.helperRoleId = interaction.values[0];

    // Save ticket config
    config = loadConfig();
    config.tickets = {
      panelChannelId: session.data.panelChannelId,
      categoryId: session.data.categoryId,
      transcriptChannelId: session.data.transcriptChannelId,
      helperRoleId: session.data.helperRoleId,
    };
    saveConfig(config);
    ticketSetupSessions.delete(interaction.user.id);

    // Send ticket creation embed to panel channel
    const panelChannel = interaction.guild.channels.cache.get(session.data.panelChannelId);
    if (panelChannel && panelChannel.isTextBased()) {
      const ticketEmbed = new EmbedBuilder()
        .setTitle("Support Tickets")
        .setDescription("Need support or have inquiries? Click below to open a private ticket.")
        .setColor(0x5865f2);

      const ticketButton = new ButtonBuilder()
        .setCustomId("button_create_ticket")
        .setLabel("Open Ticket")
        .setEmoji("📩")
        .setStyle(ButtonStyle.Primary);

      const buttonRow = new ActionRowBuilder().addComponents(ticketButton);

      try {
        await panelChannel.send({ embeds: [ticketEmbed], components: [buttonRow] });
      } catch (err) {
        console.error("[AeroBot] Failed to post ticket panel:", err);
        return interaction.editReply({
          content: `⚠️ Settings were saved, but I couldn't post the panel in <#${session.data.panelChannelId}>. Give me View Channel + Send Messages + Embed Links there and run \`/setuptickets\` again.`,
          components: [],
        });
      }
    }

    return interaction.editReply({
      content: `Ticket system setup complete.\n• Panel: <#${session.data.panelChannelId}>\n• Category: <#${session.data.categoryId}>\n• Transcripts: <#${session.data.transcriptChannelId}>\n• Helper Role: <@&${session.data.helperRoleId}>\nTicket panel posted in <#${session.data.panelChannelId}>.`,
      components: [],
    });
  }

  // --------------------------------------------------------------------------
  // /update (Bulk assign role to members without any roles)
  // --------------------------------------------------------------------------
  if (interaction.isChatInputCommand() && interaction.commandName === "update") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can run this update command.",
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetRole = interaction.options.getRole("role");
    if (targetRole) {
      return assignRoleToMembersWithoutRoles(interaction, targetRole);
    }

    // If no role was passed directly in the command, fetch members and show interactive dropdown
    const allMembers = await interaction.guild.members.fetch();
    const noRoleMembers = allMembers.filter(
      (m) => !m.user.bot && m.roles.cache.filter((r) => r.id !== interaction.guild.id).size === 0
    );

    if (noRoleMembers.size === 0) {
      return interaction.editReply({
        content: `✅ All members in **${interaction.guild.name}** already have at least one role assigned. No actions needed.`,
      });
    }

    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId("update_select_assign_role")
      .setPlaceholder("Select a role to assign to all roleless members");

    const row = new ActionRowBuilder().addComponents(roleSelect);

    return interaction.editReply({
      content: `Found **${noRoleMembers.size}** member(s) with no roles assigned.\nSelect the role you would like to assign to all of them below:`,
      components: [row],
    });
  }

  // Handle Role Selection menu from /update
  if (interaction.isRoleSelectMenu() && interaction.customId === "update_select_assign_role") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can perform this action.",
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferUpdate();

    const selectedRoleId = interaction.values[0];
    const targetRole = interaction.guild.roles.cache.get(selectedRoleId);

    if (!targetRole) {
      return interaction.editReply({
        content: "❌ Selected role could not be found.",
        components: [],
      });
    }

    return assignRoleToMembersWithoutRoles(interaction, targetRole);
  }

  // --------------------------------------------------------------------------
  // /updatesecond (Transfer members from one role to another)
  // --------------------------------------------------------------------------
  if (interaction.isChatInputCommand() && interaction.commandName === "updatesecond") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can run this command.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const fromRole = interaction.options.getRole("from");
    const toRole = interaction.options.getRole("to");
    const removeOldRole = interaction.options.getBoolean("remove_old_role") ?? true;

    // If both roles were supplied directly in the command
    if (fromRole && toRole) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return transferRoleMembers(interaction, fromRole, toRole, removeOldRole);
    }

    // If fromRole was supplied but toRole was not
    if (fromRole && !toRole) {
      updateSecondSessions.set(interaction.user.id, {
        fromRoleId: fromRole.id,
        removeOldRole,
      });

      const toSelect = new RoleSelectMenuBuilder()
        .setCustomId("update_second_select_to_role")
        .setPlaceholder("Select the destination role to transfer members TO");

      const row = new ActionRowBuilder().addComponents(toSelect);

      return interaction.reply({
        content: `Selected source role: <@&${fromRole.id}>.\nNow select the destination role to transfer these members to:`,
        components: [row],
        flags: MessageFlags.Ephemeral,
      });
    }

    // If neither role was supplied, start interactive wizard (Step 1: Select source role)
    updateSecondSessions.set(interaction.user.id, {
      removeOldRole,
    });

    const fromSelect = new RoleSelectMenuBuilder()
      .setCustomId("update_second_select_from_role")
      .setPlaceholder("Select the role you want to transfer members FROM");

    const row = new ActionRowBuilder().addComponents(fromSelect);

    return interaction.reply({
      content: "**Step 1/2:** Select the role containing the members you want to transfer:",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  }

  // Handle Step 1 Selection for /updatesecond
  if (interaction.isRoleSelectMenu() && interaction.customId === "update_second_select_from_role") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can perform this action.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const session = updateSecondSessions.get(interaction.user.id) || { removeOldRole: true };
    session.fromRoleId = interaction.values[0];
    updateSecondSessions.set(interaction.user.id, session);

    const toSelect = new RoleSelectMenuBuilder()
      .setCustomId("update_second_select_to_role")
      .setPlaceholder("Select the destination role to transfer members TO");

    const row = new ActionRowBuilder().addComponents(toSelect);

    return interaction.update({
      content: `**Step 2/2:** Source role set to <@&${session.fromRoleId}>.\nNow select the destination role to transfer these members to:`,
      components: [row],
    });
  }

  // Handle Step 2 Selection for /updatesecond
  if (interaction.isRoleSelectMenu() && interaction.customId === "update_second_select_to_role") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can perform this action.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const session = updateSecondSessions.get(interaction.user.id);
    if (!session || !session.fromRoleId) {
      return interaction.update({
        content: "❌ Session expired or invalid. Please run `/updatesecond` again.",
        components: [],
      });
    }

    await interaction.deferUpdate();

    const fromRole = interaction.guild.roles.cache.get(session.fromRoleId);
    const toRole = interaction.guild.roles.cache.get(interaction.values[0]);
    const removeOldRole = session.removeOldRole ?? true;

    updateSecondSessions.delete(interaction.user.id);

    if (!fromRole || !toRole) {
      return interaction.editReply({
        content: "❌ One or both selected roles could not be found.",
        components: [],
      });
    }

    return transferRoleMembers(interaction, fromRole, toRole, removeOldRole);
  }

  // --------------------------------------------------------------------------
  // 3. BUTTON: VERIFY MEMBER
  // --------------------------------------------------------------------------
  if (interaction.isButton() && interaction.customId === "button_verify_member") {
    // Acknowledge first: adding + removing roles is two API calls and can take
    // longer than Discord's 3s window (that caused "Unknown interaction").
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    config = loadConfig();
    const verifiedRoleId = config.verification?.verifiedRoleId;
    const joinRoleId = config.verification?.joinRoleId;

    if (!verifiedRoleId) {
      return interaction.editReply({
        content: "Verification role is not configured yet. Please contact an administrator.",
      });
    }

    const verifiedRole = interaction.guild.roles.cache.get(verifiedRoleId);
    if (!verifiedRole) {
      return interaction.editReply({
        content: "The verified role no longer exists. Please contact an administrator to re-run `/setup`.",
      });
    }

    try {
      // interaction.member comes with the click (no REST lookup: GET /guilds/x/members/y
      // returns 403 40333 on this guild). Only fetch if discord.js handed us a raw object.
      const member =
        typeof interaction.member?.roles?.add === "function"
          ? interaction.member
          : await interaction.guild.members.fetch(interaction.user.id);
      const joinRole = joinRoleId ? interaction.guild.roles.cache.get(joinRoleId) : null;
      const alreadyVerified = member.roles.cache.has(verifiedRole.id);

      if (!alreadyVerified) await member.roles.add(verifiedRole, "Verified via button");
      if (joinRole && member.roles.cache.has(joinRole.id)) await member.roles.remove(joinRole, "Verified via button");

      return interaction.editReply({
        content: alreadyVerified ? "You're already verified." : "Verification complete. Access granted.",
      });
    } catch (err) {
      console.error(`[AeroBot] Verify failed for ${interaction.user.tag}:`, err);
      return interaction.editReply({
        content: "Could not assign the verified role. Please contact an administrator (the bot's role must be above the verified role).",
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. BUTTON: CREATE TICKET
  // --------------------------------------------------------------------------
  if (interaction.isButton() && interaction.customId === "button_create_ticket") {
    config = loadConfig();
    const categoryId = config.tickets?.categoryId;
    const helperRoleId = config.tickets?.helperRoleId;

    // Channel creation can exceed Discord's 3s response window
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // Channel name is sanitized the same way for creation and the duplicate check
    // (usernames may contain "." etc., which would otherwise never match and allow duplicates)
    const channelName = `ticket-${interaction.user.username.toLowerCase().replace(/[^a-z0-9_-]/g, "") || interaction.user.id}`;
    // The owner's id goes in the topic so the check still works if they rename.
    const ownerTag = `Ticket owner: ${interaction.user.id}`;

    // Check if user already has an open ticket
    const existingTicket = interaction.guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        (c.name === channelName || (c.topic || "").includes(ownerTag)) &&
        (!categoryId || c.parentId === categoryId)
    );

    if (existingTicket) {
      return interaction.editReply({ content: `You already have an open ticket in <#${existingTicket.id}>.` });
    }

    if (ticketsBeingCreated.has(interaction.user.id)) {
      return interaction.editReply({ content: "Your ticket is already being created, one moment." });
    }
    ticketsBeingCreated.add(interaction.user.id);

    try {

      const permissionOverwrites = [
        {
          id: interaction.guild.roles.everyone.id,
          deny: [PermissionsBitField.Flags.ViewChannel],
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.AttachFiles,
            PermissionsBitField.Flags.ReadMessageHistory,
          ],
        },
        {
          id: client.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ManageChannels,
            PermissionsBitField.Flags.ReadMessageHistory, // needed to build the transcript
            PermissionsBitField.Flags.EmbedLinks,
            PermissionsBitField.Flags.AttachFiles,
          ],
        },
      ];

      if (helperRoleId) {
        permissionOverwrites.push({
          id: helperRoleId,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.AttachFiles,
            PermissionsBitField.Flags.ReadMessageHistory,
            PermissionsBitField.Flags.ManageMessages,
          ],
        });
      }

      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        parent: categoryId || undefined,
        topic: ownerTag,
        permissionOverwrites,
      });

      const ticketWelcome = new EmbedBuilder()
        .setTitle(`Ticket: ${interaction.user.username}`)
        .setDescription(
          `Welcome <@${interaction.user.id}>. Describe your issue or question below.\n${
            helperRoleId ? `Support staff with <@&${helperRoleId}> have access to assist you.` : "Support staff will assist you shortly."
          }`
        )
        .setColor(0x5865f2)
        .setTimestamp();

      const closeButton = new ButtonBuilder()
        .setCustomId("button_close_ticket")
        .setLabel("Close Ticket")
        .setStyle(ButtonStyle.Danger);

      const row = new ActionRowBuilder().addComponents(closeButton);

      await ticketChannel.send({
        content: `<@${interaction.user.id}> ${helperRoleId ? `<@&${helperRoleId}>` : ""}`,
        embeds: [ticketWelcome],
        components: [row],
      });

      return interaction.editReply({
        content: `Ticket created: <#${ticketChannel.id}>`,
      });
    } catch (err) {
      console.error("[AeroBot] Error creating ticket:", err);
      return interaction.editReply({
        content: "Error creating ticket channel. Check bot channel management permissions.",
      });
    } finally {
      ticketsBeingCreated.delete(interaction.user.id);
    }
  }

  // --------------------------------------------------------------------------
  // 5. BUTTON: CLOSE TICKET & SAVE TRANSCRIPT
  // --------------------------------------------------------------------------
  if (interaction.isButton() && interaction.customId === "button_close_ticket") {
    config = loadConfig();
    const transcriptChannelId = config.tickets?.transcriptChannelId;
    const channel = interaction.channel;

    // Sanity check: only ever delete ticket channels
    if (!channel?.name?.startsWith("ticket-")) {
      return interaction.reply({ content: "❌ This is not a ticket channel.", flags: MessageFlags.Ephemeral });
    }
    if (ticketsBeingClosed.has(channel.id)) {
      return interaction.reply({ content: "This ticket is already closing.", flags: MessageFlags.Ephemeral });
    }
    ticketsBeingClosed.add(channel.id);

    await interaction.reply({
      content: "Saving transcript and closing ticket in 5 seconds...",
    });

    try {
      // Fetch the whole conversation for the transcript (100 per request, up to 1000)
      const collected = [];
      let before;
      for (let page = 0; page < 10; page++) {
        const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
        if (batch.size === 0) break;
        collected.push(...batch.values());
        before = batch.last().id;
        if (batch.size < 100) break;
      }
      const sorted = collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

      let transcriptText = `--- TICKET TRANSCRIPT ---\n`;
      transcriptText += `Channel: #${interaction.channel.name}\n`;
      transcriptText += `Closed by: ${interaction.user.tag}\n`;
      transcriptText += `Date: ${new Date().toISOString()}\n`;
      transcriptText += `-------------------------\n\n`;

      sorted.forEach((m) => {
        const attachments = m.attachments.size ? ` [attachments: ${m.attachments.map((a) => a.url).join(", ")}]` : "";
        const embedNote = m.embeds.length && !m.content ? " [embed]" : "";
        transcriptText += `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}${embedNote}${attachments}\n`;
      });

      if (transcriptChannelId) {
        const transcriptChannel = interaction.guild.channels.cache.get(transcriptChannelId);
        if (transcriptChannel && transcriptChannel.isTextBased()) {
          const attachment = new AttachmentBuilder(Buffer.from(transcriptText, "utf-8"), {
            name: `${channel.name}-transcript.txt`,
          });

          const logEmbed = new EmbedBuilder()
            .setTitle("Ticket Closed")
            .addFields(
              { name: "Ticket", value: channel.name, inline: true },
              { name: "Closed By", value: interaction.user.tag, inline: true }
            )
            .setColor(0xef4444)
            .setTimestamp();

          await transcriptChannel.send({ embeds: [logEmbed], files: [attachment] });
        }
      }

      setTimeout(async () => {
        try {
          await channel.delete(`Ticket closed by ${interaction.user.tag}`);
        } catch (e) {
          ticketsBeingClosed.delete(channel.id);
          console.error("[AeroBot] Error deleting ticket channel:", e);
        }
      }, 5000);
    } catch (err) {
      // Channel is NOT deleted here, so no conversation is lost without a transcript
      ticketsBeingClosed.delete(channel.id);
      console.error("[AeroBot] Error generating transcript:", err);
      await interaction
        .editReply({ content: "❌ Failed to save the transcript, so the ticket was left open. Check the bot's permissions and try again." })
        .catch(() => {});
    }
  }

  // ==========================================================================
  // SCRIPTS PANEL + EMBED MAKER
  // ==========================================================================

  // /scripts — admin posts the live panel into the current channel.
  if (interaction.isChatInputCommand() && interaction.commandName === "scripts") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can post the scripts panel.",
        flags: MessageFlags.Ephemeral,
      });
    }
    const panel = loadPanel();
    if (panel.scripts.length === 0) {
      return interaction.reply({
        content: "No scripts are set up yet. Run `/embedmaker` to add some first.",
        flags: MessageFlags.Ephemeral,
      });
    }
    return postPanelHere(interaction, panel);
  }

  // /embedmaker — admin-only editor for the scripts panel.
  if (interaction.isChatInputCommand() && interaction.commandName === "embedmaker") {
    if (!isOwner) {
      return interaction.reply({
        content: "Only the server owner or administrators can use the embed maker.",
        flags: MessageFlags.Ephemeral,
      });
    }
    return interaction.reply(buildPanelEditor(loadPanel()));
  }

  // Every editor control (buttons, selects, modals) is admin-only. Reply instead
  // of silently returning, or the click shows "This interaction failed".
  if (
    (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) &&
    interaction.customId.startsWith("em_") &&
    !isOwner
  ) {
    return interaction.reply({
      content: "Only the server owner or administrators can use the embed maker.",
      flags: MessageFlags.Ephemeral,
    });
  }

  // Editor: back to the editor view.
  if (interaction.isButton() && interaction.customId === "em_manage_back") {
    return interaction.update(buildPanelEditor(loadPanel()));
  }

  // Editor: "Add script" -> modal.
  if (interaction.isButton() && interaction.customId === "em_add") {
    return interaction.showModal(buildScriptModal("em_add_modal"));
  }

  // Editor: add-script modal submitted.
  if (interaction.isModalSubmit() && interaction.customId === "em_add_modal") {
    const panel = loadPanel();
    if (panel.scripts.length >= MAX_SCRIPTS) {
      return interaction.reply({ content: `You can have at most ${MAX_SCRIPTS} scripts.`, flags: MessageFlags.Ephemeral });
    }
    const name = interaction.fields.getTextInputValue("name").trim();
    if (!name) {
      return interaction.reply({ content: "A script name is required.", flags: MessageFlags.Ephemeral });
    }
    panel.scripts.push({
      id: panelNewId(),
      name: name.slice(0, 80),
      desc: interaction.fields.getTextInputValue("desc").trim().slice(0, 300),
      features: parseFeatures(interaction.fields.getTextInputValue("features")),
    });
    savePanel(panel);
    return interaction.update(buildPanelEditor(panel));
  }

  // Editor: "Edit script" -> pick which one.
  if (interaction.isButton() && interaction.customId === "em_edit") {
    const panel = loadPanel();
    if (panel.scripts.length === 0) return interaction.update(buildPanelEditor(panel));
    const select = new StringSelectMenuBuilder()
      .setCustomId("em_edit_select")
      .setPlaceholder("Pick a script to edit")
      .addOptions(panel.scripts.map((s) => ({ label: s.name.slice(0, 100), value: s.id })));
    const back = new ButtonBuilder().setCustomId("em_manage_back").setLabel("Cancel").setStyle(ButtonStyle.Secondary);
    return interaction.update({
      embeds: [new EmbedBuilder().setTitle("Edit a script").setColor(panelColor(panel.header.color)).setDescription("Choose which script to edit.")],
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(back)],
    });
  }

  // Editor: a script was chosen to edit -> prefilled modal.
  if (interaction.isStringSelectMenu() && interaction.customId === "em_edit_select") {
    const panel = loadPanel();
    const s = panel.scripts.find((x) => x.id === interaction.values[0]);
    if (!s) return interaction.update(buildPanelEditor(panel));
    return interaction.showModal(buildScriptModal(`em_edit_modal:${s.id}`, s));
  }

  // Editor: edit-script modal submitted.
  if (interaction.isModalSubmit() && interaction.customId.startsWith("em_edit_modal:")) {
    const id = interaction.customId.split(":")[1];
    const panel = loadPanel();
    const s = panel.scripts.find((x) => x.id === id);
    if (!s) return interaction.reply({ content: "That script no longer exists.", flags: MessageFlags.Ephemeral });
    const name = interaction.fields.getTextInputValue("name").trim();
    if (!name) return interaction.reply({ content: "A script name is required.", flags: MessageFlags.Ephemeral });
    s.name = name.slice(0, 80);
    s.desc = interaction.fields.getTextInputValue("desc").trim().slice(0, 300);
    const rawFeatures = interaction.fields.getTextInputValue("features");
    const keepIfBlank = interaction.customId.endsWith(":keep");
    if (!(keepIfBlank && !rawFeatures.trim())) s.features = parseFeatures(rawFeatures);
    delete s.emoji;
    savePanel(panel);
    return interaction.update(buildPanelEditor(panel));
  }

  // Editor: "Remove script" -> pick which one.
  if (interaction.isButton() && interaction.customId === "em_remove") {
    const panel = loadPanel();
    if (panel.scripts.length === 0) return interaction.update(buildPanelEditor(panel));
    const select = new StringSelectMenuBuilder()
      .setCustomId("em_remove_select")
      .setPlaceholder("Pick a script to remove")
      .addOptions(panel.scripts.map((s) => ({ label: s.name.slice(0, 100), value: s.id })));
    const back = new ButtonBuilder().setCustomId("em_manage_back").setLabel("Cancel").setStyle(ButtonStyle.Secondary);
    return interaction.update({
      embeds: [new EmbedBuilder().setTitle("Remove a script").setColor(0xef4444).setDescription("Choose which script to delete. This can't be undone.")],
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(back)],
    });
  }

  // Editor: a script was chosen to remove.
  if (interaction.isStringSelectMenu() && interaction.customId === "em_remove_select") {
    const panel = loadPanel();
    panel.scripts = panel.scripts.filter((x) => x.id !== interaction.values[0]);
    savePanel(panel);
    return interaction.update(buildPanelEditor(panel));
  }

  // Editor: "Edit title/intro" -> modal.
  if (interaction.isButton() && interaction.customId === "em_header") {
    const panel = loadPanel();
    const modal = new ModalBuilder().setCustomId("em_header_modal").setTitle("Panel header");
    const title = new TextInputBuilder()
      .setCustomId("title")
      .setLabel("Title")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(240)
      .setRequired(true)
      .setValue(panel.header.title || "");
    const intro = new TextInputBuilder()
      .setCustomId("intro")
      .setLabel("Intro text (shown above the scripts)")
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(1000)
      .setRequired(false)
      .setValue(panel.header.intro || "");
    const color = new TextInputBuilder()
      .setCustomId("color")
      .setLabel("Color hex (e.g. 5865F2)")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(7)
      .setRequired(false)
      .setValue(panel.header.color || PANEL_DEFAULT_COLOR);
    modal.addComponents(
      new ActionRowBuilder().addComponents(title),
      new ActionRowBuilder().addComponents(intro),
      new ActionRowBuilder().addComponents(color)
    );
    return interaction.showModal(modal);
  }

  // Editor: header modal submitted.
  if (interaction.isModalSubmit() && interaction.customId === "em_header_modal") {
    const panel = loadPanel();
    panel.header.title = interaction.fields.getTextInputValue("title").trim().slice(0, 240) || "Hub Scripts";
    panel.header.intro = interaction.fields.getTextInputValue("intro").trim().slice(0, 1000);
    const colorRaw = interaction.fields.getTextInputValue("color").trim();
    panel.header.color = /^#?[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw.replace("#", "") : PANEL_DEFAULT_COLOR;
    savePanel(panel);
    return interaction.update(buildPanelEditor(panel));
  }

  // Editor: live preview (overview + working buttons, plus a back-to-editor row).
  if (interaction.isButton() && interaction.customId === "em_preview") {
    return interaction.update(buildPanelOverview(loadPanel(), { withEditorBack: true }));
  }

  // Editor: post the panel into the channel.
  if (interaction.isButton() && interaction.customId === "em_post") {
    const panel = loadPanel();
    if (panel.scripts.length === 0) {
      return interaction.reply({ content: "Add at least one script first.", flags: MessageFlags.Ephemeral });
    }
    return postPanelHere(interaction, panel);
  }

  // Public panel: a script button swaps the message to that script's features.
  if (interaction.isButton() && interaction.customId.startsWith("sv:")) {
    const id = interaction.customId.slice(3);
    return interaction.update(buildScriptFeatures(loadPanel(), id));
  }

  // Public panel: "Back to all scripts". Inside the editor's (ephemeral) preview,
  // keep the "Back to editor" row so the admin isn't stranded.
  if (interaction.isButton() && interaction.customId === "svback") {
    const inPreview = Boolean(interaction.message?.flags?.has(MessageFlags.Ephemeral));
    return interaction.update(buildPanelOverview(loadPanel(), { withEditorBack: inPreview }));
  }
}

client.on("error", (err) => console.error("[AeroBot] Client error:", err));
process.on("unhandledRejection", (err) => console.error("[AeroBot] Unhandled rejection:", err));

async function start() {
  if (!token) {
    console.log("[AeroBot] No token provided in config.json. Add token to start bot.");
    return;
  }

  const lock = await acquireSingleInstanceLock();
  if (!lock) {
    const pid = await readLockOwnerPid();
    console.error(
      `[AeroBot] Another copy of the bot is already running${pid ? ` (PID ${pid})` : ""}. ` +
        "Two copies fight over every button click and cause 'Unknown interaction' errors."
    );
    console.error("[AeroBot] Stop it first with:  npm run stop   (then start again)");
    process.exit(1);
  }

  const shutdown = (signal) => {
    console.log(`[AeroBot] ${signal} received, shutting down.`);
    client.destroy().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  client.login(token).catch((err) => {
    console.error(`[AeroBot] Login failed: ${err.message}`);
    if (/disallowed intents/i.test(err.message)) {
      console.error("[AeroBot] Enable Server Members + Message Content intents in the Developer Portal > Bot tab.");
    } else if (/invalid token|TokenInvalid/i.test(err.message)) {
      console.error("[AeroBot] The token in config.json / DISCORD_BOT_TOKEN is invalid.");
    }
    process.exit(1);
  });
}

module.exports = {
  client,
  handleInteraction,
  handleInteractionError,
  buildPanelOverview,
  buildScriptFeatures,
  buildPanelEditor,
  buildScriptModal,
  loadPanel,
  parseFeatures,
  LOCK_PORT,
};

if (require.main === module) start();
