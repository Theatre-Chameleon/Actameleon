<script setup>
import { ref, reactive, watch, computed } from 'vue';
import ScriptDisplay from './components/ScriptDisplay.vue';
import SceneNav from './components/SceneNav.vue';
import ScriptSelector from './components/ScriptSelector.vue';
import FilterSheet from './components/FilterSheet.vue';
import ActiveFilters from './components/ActiveFilters.vue';
import scripts from './assets/scripts.json';
import t2v from './services/text2voice.js';
import { actorColorsForScript } from './services/actorColor.js';

const safeJSONparse = (str) => {
  try {
    return JSON.parse(str);
  } catch (e) {
    return null;
  }
};

const selectedScript = ref(safeJSONparse(localStorage.getItem('script')) || 'fools');

// One definition, used both for a fresh config and for filling gaps in a
// stored one. Config is merged rather than replaced when switching scripts, so
// without this a key absent from an older saved config would silently keep the
// previous script's value.
const defaultConfig = () => ({
  selectedActors: [],
  selectedActs: [],
  selectedScenes: [],
  showLinesPrior: false,
  hideText: false,
  highlightOnly: false,
  skipMyLines: false,
  skipSpeed: 1,
  colorActors: false,
  actorHueOverrides: {}
});

const configFor = (scriptName) => ({
  ...defaultConfig(),
  ...(safeJSONparse(localStorage.getItem(`config.${scriptName}`)) || {})
});

const config = reactive(configFor(selectedScript.value));

// Modal states
const showScriptSelector = ref(false);
const showFilterSheet = ref(false);

const markActive = (script) => {
  if (!script.acts) return script;
  
  script.acts.forEach(act => {
    act.active = config.selectedActs.length == 0 ? true : config.selectedActs.includes(act.actNumber);
    act.scenes.forEach(scene => {
      scene.active = config.selectedScenes.length == 0 ? true : config.selectedScenes.includes(scene.sceneNumber);

      for (let i = 0; i < scene.lines.length; i++) {
        const line = scene.lines[i];
        if (config.selectedActors.length == 0) {
          line.state = "show";
          line.mine = false;
        } else {
          const isSelectedActor = config.selectedActors.includes(line.actor);
          // Whether this line belongs to someone the user is rehearsing,
          // independent of state: in highlight mode it is "highlight", in
          // filter mode "show", and colour coding styles both the same way.
          line.mine = isSelectedActor;
          
          if (config.highlightOnly) {
            // Highlight mode: show all, but mark selected for highlighting
            line.state = isSelectedActor ? "highlight" : "show";
          } else {
            // Filter mode: hide non-selected actors
            line.state = isSelectedActor ? "show" : "hide";
          }
          
          // Cue lines logic (only in filter mode, not highlight mode)
          if (!config.highlightOnly && config.showLinesPrior && line.state == "show") {
            for (let j = i - 1; j >= 0; j--) {
              if (scene.lines[j].state == 'hide') scene.lines[j].state = "clue";
              if (scene.lines[j].actor) break;
            }
          }
        }
      }
    });
  });
  return script;
};

const script = reactive({});

// Set when the selected script could not be fetched. Scripts are cached for
// offline use only once they have been opened, so this is the normal outcome
// of picking a never-opened script without a connection.
const loadError = ref(false);

const loadScript = async (scriptRef) => {
  if (!scriptRef) return;
  loadError.value = false;
  if(!scriptRef.script) {
    try {
    
      const response = await fetch(scriptRef.url);
      if (!response.ok) {
        throw new Error('Network response was not ok');
      }
      scriptRef.script = await response.json();
      
    } catch (error) {
      console.error('Failed to load script data:', error);
      // Drop the previous script's acts rather than show them under the
      // newly selected title.
      script.acts = [];
      loadError.value = true;
      return;
    }
  }
  // Language lives in the registry, not in the parsed JSON: the sync job
  // regenerates the JSON from the Google Doc and would drop it.
  Object.assign(script, scriptRef.script, {
    language: scriptRef.language || 'ru',
    ttsFallback: scriptRef.ttsFallback || []
  });
  markActive(script);
};

const loadSelectedScript = async () => {
  let scriptRef = scripts.find(s => s.name === selectedScript.value);
  if(!scriptRef) {
    scriptRef = scripts[0];
    selectedScript.value = scriptRef.name;
  }
  await loadScript(scriptRef);
  Object.assign(config, configFor(selectedScript.value));
}


watch(selectedScript, (newVal) => {
  if(typeof(newVal) == 'undefined') newVal = scripts[0];
  localStorage.setItem('script', JSON.stringify(newVal));
  loadSelectedScript();
}, { immediate: true });

// Which settings actually change what gets read aloud. Purely cosmetic options
// are left out so toggling them does not stop playback mid-rehearsal.
const playbackSignature = (c) => JSON.stringify([
  c.selectedActors, c.selectedActs, c.selectedScenes,
  c.showLinesPrior, c.hideText, c.highlightOnly, c.skipMyLines, c.skipSpeed
]);
let lastPlaybackSignature = playbackSignature(config);

watch(config, (newVal) => {
  markActive(script);
  const signature = playbackSignature(newVal);
  if (signature !== lastPlaybackSignature) {
    lastPlaybackSignature = signature;
    t2v.cancel();
  }
  localStorage.setItem(`config.${selectedScript.value}`, JSON.stringify(newVal));
});

const actorColors = computed(() =>
  config.colorActors ? actorColorsForScript(script, config.actorHueOverrides || {}) : null
);

const scrollToTop = () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

const playFrom = (sceneNumber) => {
  t2v.cancel();
  t2v.toggleReading(script, config, sceneNumber);
};

// Get current script title
const currentScriptTitle = computed(() => {
  const s = scripts.find(s => s.name === selectedScript.value);
  return s?.title || 'Select Script';
});

// Script metadata for selector
const scriptMetadata = computed(() => {
  const metadata = {};
  scripts.forEach(s => {
    if (s.script) {
      const acts = s.script.acts || [];
      const actors = new Set();
      let sceneCount = 0;
      
      acts.forEach(act => {
        sceneCount += act.scenes?.length || 0;
        act.scenes?.forEach(scene => {
          scene.lines?.forEach(line => {
            if (line.actor) actors.add(line.actor);
          });
        });
      });
      
      metadata[s.name] = {
        actCount: acts.length,
        sceneCount,
        actorCount: actors.size
      };
    }
  });
  return metadata;
});

// Remove filter handlers
const removeActor = (actor) => {
  const index = config.selectedActors.indexOf(actor);
  if (index > -1) {
    config.selectedActors.splice(index, 1);
  }
};

const removeScene = (sceneNumber) => {
  const index = config.selectedScenes.indexOf(sceneNumber);
  if (index > -1) {
    config.selectedScenes.splice(index, 1);
  }
};

// Select script handler
const selectScript = (scriptName) => {
  selectedScript.value = scriptName;
};
</script>

<template>
  <div id="app" class="container mx-auto p-4">
    <!-- Script Selector Trigger -->
    <button @click="showScriptSelector = true" class="script-selector-trigger">
      <div class="script-trigger-content">
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-gray-400">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
        </svg>
        <span class="script-trigger-title">{{ currentScriptTitle }}</span>
      </div>
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-gray-400">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    </button>
    
    <!-- Active Filters Bar -->
    <ActiveFilters 
      :config="config"
      :script="script"
      :actor-colors="actorColors"
      @open-sheet="showFilterSheet = true"
      @remove-actor="removeActor"
      @remove-scene="removeScene"
    />

    <!-- Script Content -->
    <p v-if="loadError" role="alert" class="my-8 text-center text-gray-500 dark:text-gray-400">
      This script could not be loaded. Scripts are saved for offline use the first time they are opened, so open it once while online.
    </p>

    <ScriptDisplay :script="script" :hide-to-check="config.hideText" :actor-colors="actorColors" v-if="script" v-cloak @play-from="playFrom"/>

    <!-- Floating Action Buttons -->
    <div class="fab-container">
      <SceneNav :script="script" v-if="script.acts" />
      <button @click="t2v.toggleReading(script, config)" class="fab fab-read" v-if="t2v.available">
        <svg v-if="!t2v.speaking.value" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
        <svg v-else xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <rect x="6" y="4" width="4" height="16"></rect>
          <rect x="14" y="4" width="4" height="16"></rect>
        </svg>
        <span class="fab-label">{{ t2v.speaking.value ? "Stop" : "Read" }}</span>
      </button>
      <button @click="t2v.skipToNext()" class="fab fab-next" v-if="t2v.speaking.value">
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <polygon points="5 3 15 12 5 21 5 3"></polygon>
          <rect x="16" y="3" width="3" height="18"></rect>
        </svg>
        <span class="fab-label">Next</span>
      </button>
      <button @click="scrollToTop" class="fab fab-top">
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="18 15 12 9 6 15"></polyline>
        </svg>
        <span class="fab-label">Top</span>
      </button>
    </div>
    
    <!-- Modals -->
    <ScriptSelector 
      :open="showScriptSelector"
      :scripts="scripts"
      :selected="selectedScript"
      :script-metadata="scriptMetadata"
      @select="selectScript"
      @close="showScriptSelector = false"
    />
    
    <FilterSheet
      :open="showFilterSheet"
      :script="script"
      :config="config"
      :actor-colors="actorColors"
      @close="showFilterSheet = false"
    />
  </div>
</template>

<style scoped>
.script-selector-trigger {
  @apply w-full flex items-center justify-between p-4 mb-3;
  @apply bg-white dark:bg-gray-800 rounded-xl;
  @apply border dark:border-gray-700;
  @apply cursor-pointer text-left;
  @apply hover:border-blue-300 dark:hover:border-blue-600;
  @apply transition-colors;
}

.script-trigger-content {
  @apply flex items-center gap-3;
}

.script-trigger-title {
  @apply text-lg font-medium;
}
</style>
