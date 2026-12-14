<script setup lang="ts">
import type { AdminField } from '@easy-cms/core'
import { computed, defineAsyncComponent, inject, onMounted, ref } from 'vue'
import AiButton from '../components/AiButton.vue'
import PluginElement from '../components/PluginElement.vue'
import ZoneNote from '../components/ZoneNote.vue'
import { aiFeature, loadAiStatus } from '../lib/ai'
import { api } from '../lib/api'
import { contentLocale } from '../lib/content-locale'
import { fieldInputId } from '../lib/error-target'
import { fromLocalInput, toLocalInput } from '../lib/fields'
import { label, t } from '../lib/i18n'
import { FORM } from '../lib/plugins'
import { findCollection, session } from '../lib/session'
import { zoneDiffers } from '../lib/time-zone'
import { hasText, TRANSLATION, valueIn } from '../lib/translation'
import ApiKeyPermissions from './ApiKeyPermissions.vue'
import ArrayField from './ArrayField.vue'
import BlocksField from './BlocksField.vue'
import FieldList from './FieldList.vue'
import JoinField from './JoinField.vue'
import RelationshipField from './RelationshipField.vue'
import UploadField from './UploadField.vue'
import UploadManyField from './UploadManyField.vue'

// Tiptap is large; load it only when a rich text field is shown (NFR-PERF-03).
const RichTextField = defineAsyncComponent(() => import('./RichTextField.vue'))

const props = defineProps<{
  field: AdminField
  modelValue: unknown
  path: string
  errors: Record<string, string[]>
  readOnly: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [unknown] }>()

const id = computed(() => fieldInputId(props.path))
const errorId = computed(() => `${id.value}-error`)
const messages = computed(() => props.errors[props.path] ?? [])
const invalid = computed(() => messages.value.length > 0)
const text = computed(() => label(props.field.label, props.field.name))
const set = (value: unknown) => emit('update:modelValue', value)
/** The user's role can't read media (Settings → Roles): uploads are shown as they are, unchanged. */
const noMedia = computed(
  () => props.field.type === 'upload' && findCollection('media')?.permissions.read === false,
)

const jsonText = ref(
  props.field.type === 'json' ? JSON.stringify(props.modelValue ?? null, null, 2) : '',
)
const jsonError = ref(false)
function onJsonInput(value: string) {
  jsonText.value = value
  if (value.trim() === '') {
    jsonError.value = false
    set(null)
    return
  }
  try {
    set(JSON.parse(value))
    jsonError.value = false
  } catch {
    jsonError.value = true
  }
}

function toggleOption(value: string, checked: boolean) {
  const current = Array.isArray(props.modelValue) ? (props.modelValue as string[]) : []
  set(checked ? [...current, value] : current.filter((v) => v !== value))
}

// AI alt text (#358): on a media file's `alt`, once it is saved (the server reads the file).
const form = inject(FORM, null)
const isAlt = computed(
  () => form?.collection === 'media' && props.path === 'alt' && props.field.type === 'text',
)
// AI translation (#358): a top-level localized text field, edited in another locale than the
// default, whose default-locale value has text.
const translation = inject(TRANSLATION, null)
const defaultLocale = computed(() => session.schema?.localization?.defaultLocale ?? null)
const isTranslatable = computed(
  () =>
    !!form &&
    !!props.field.localized &&
    !props.path.includes('.') &&
    ['text', 'textarea', 'richText'].includes(props.field.type),
)
onMounted(() => {
  if (isAlt.value || isTranslatable.value) void loadAiStatus()
})
const translateAi = computed(() => {
  const from = defaultLocale.value
  const to = contentLocale()
  return (
    isTranslatable.value &&
    !props.readOnly &&
    !!from &&
    !!to &&
    to !== from &&
    (form?.id.value != null || !!form?.global) &&
    hasText(valueIn(translation?.source.value ?? null, props.field.name, from)) &&
    aiFeature('translate')
  )
})
const fromLanguage = computed(() => (defaultLocale.value ?? '').toUpperCase())
async function translateField() {
  if (!form) return
  const filled =
    typeof props.modelValue === 'string' ? props.modelValue.trim() : hasText(props.modelValue)
  if (filled && !window.confirm(t('ai.replaceTranslation'))) return
  await runAi(async () => {
    const { value } = await api<{ value: unknown }>('POST', '/admin/ai/translate', {
      ...(form.collection
        ? { collection: form.collection, id: form.id.value }
        : { global: form.global }),
      field: props.field.name,
      from: defaultLocale.value,
      to: contentLocale(),
    })
    return value
  }, 'ai.translatedHint')
}
const altAi = computed(
  () => isAlt.value && !props.readOnly && form?.id.value != null && aiFeature('alt-text'),
)
const aiBusy = ref(false)
/** The value came from AI and wasn't changed since: the field says so, to check it. */
const aiWritten = ref(false)
/** What was there before, for Undo beside the field (a toast is out of reach in a drawer). */
let beforeAi: unknown = null
/** Why AI couldn't write it (no connection, today's limit…), under the field. */
const aiError = ref('')
function undoAi() {
  set(beforeAi)
  aiWritten.value = false
}
/** What the hint under the field says about the AI's value. */
const aiHint = ref<'ai.writtenHint' | 'ai.translatedHint'>('ai.writtenHint')
/** Asks AI for the field's value and writes it in, for review, with Undo beside it. */
async function runAi(ask: () => Promise<unknown>, hint: typeof aiHint.value = 'ai.writtenHint') {
  aiHint.value = hint
  const before = props.modelValue
  aiBusy.value = true
  aiError.value = ''
  try {
    const value = await ask()
    if (!aiWritten.value) beforeAi = before
    set(value)
    aiWritten.value = true
  } catch (e) {
    aiError.value = (e as Error).message
  } finally {
    aiBusy.value = false
    void loadAiStatus(true)
  }
}
async function writeAlt() {
  if (!form || form.id.value == null) return
  await runAi(
    async () =>
      (
        await api<{ alt: string }>('POST', '/admin/ai/alt-text', {
          media: form.id.value,
          locale: contentLocale() ?? null,
        })
      ).alt,
  )
}

const numberValue = computed(() => (typeof props.modelValue === 'number' ? props.modelValue : ''))
function onNumber(value: string) {
  set(value === '' ? null : Number(value))
}
</script>

<template>
  <div class="field-slot" :class="field.width ? `width-${field.width.replace('/', '-')}` : undefined">
  <!-- A component from an admin module instead of the input; the label and errors stay ours. -->
  <div v-if="field.admin?.component" class="field">
    <!-- A ui field without a label shows its component alone. -->
    <span v-if="field.type !== 'ui' || field.label" :id="`${id}-label`" class="field-label">
      {{ text }}<span v-if="field.required" class="field-required" aria-hidden="true">*</span>
      <span v-if="field.localized" class="field-locale" :title="t('locale.localized')" aria-hidden="true">{{ contentLocale()?.toUpperCase() }}</span>
    </span>
    <!-- Built in: the permissions of an API key. -->
    <ApiKeyPermissions
      v-if="field.admin.component.tag === 'ecms-api-key-permissions'"
      :model-value="modelValue"
      :read-only="readOnly"
      :labelledby="`${id}-label`"
      @update:model-value="set"
    />
    <PluginElement
      v-else
      :component="field.admin.component"
      :value="modelValue ?? null"
      :path="path"
      :field="field"
      :label="text"
      :read-only="readOnly"
      :role="field.type === 'group' ? 'group' : undefined"
      :aria-labelledby="field.type !== 'ui' || field.label ? `${id}-label` : undefined"
      @change="set"
    />
    <p v-for="m in messages" :id="errorId" :key="m" class="field-error">{{ m }}</p>
  </div>

  <fieldset v-else-if="field.type === 'group'" class="group">
    <legend class="field-label">{{ text }}</legend>
    <FieldList
      :fields="field.fields ?? []"
      :model-value="(modelValue as Record<string, unknown>) ?? {}"
      :prefix="`${path}.`"
      :errors="errors"
      :read-only="readOnly"
      @update:model-value="set"
    />
  </fieldset>

  <!-- The documents pointing here (ADR-0082): a list, read on its own. -->
  <div v-else-if="field.type === 'join'" class="field">
    <span :id="`${id}-label`" class="field-label">{{ text }}</span>
    <JoinField :field="field" :label-id="`${id}-label`" />
  </div>

  <BlocksField
    v-else-if="field.type === 'blocks'"
    :field="field"
    :model-value="(modelValue as Record<string, unknown>[]) ?? []"
    :path="path"
    :errors="errors"
    :read-only="readOnly"
    @update:model-value="set"
  />

  <ArrayField
    v-else-if="field.type === 'array'"
    :field="field"
    :model-value="(modelValue as Record<string, unknown>[]) ?? []"
    :path="path"
    :errors="errors"
    :read-only="readOnly"
    @update:model-value="set"
  />

  <div v-else-if="field.type === 'boolean'" class="field">
    <label class="checkbox">
      <input
        :id="id"
        type="checkbox"
        :checked="modelValue === true"
        :disabled="readOnly"
        :aria-invalid="invalid"
        :aria-describedby="invalid ? errorId : undefined"
        @change="set(($event.target as HTMLInputElement).checked)"
      />
      <span class="field-label">{{ text }}</span>
    </label>
    <p v-for="m in messages" :id="errorId" :key="m" class="field-error">{{ m }}</p>
  </div>

  <fieldset v-else-if="field.type === 'select' && field.hasMany" class="field">
    <legend class="field-label">{{ text }}<span v-if="field.required" class="field-required" aria-hidden="true">*</span><span v-if="field.localized" class="field-locale" :title="t('locale.localized')" aria-hidden="true">{{ contentLocale()?.toUpperCase() }}</span></legend>
    <div class="options">
      <label v-for="option in field.options" :key="option.value" class="checkbox">
        <input
          type="checkbox"
          :checked="Array.isArray(modelValue) && modelValue.includes(option.value)"
          :disabled="readOnly"
          @change="toggleOption(option.value, ($event.target as HTMLInputElement).checked)"
        />
        {{ label(option.label, option.value) }}
      </label>
    </div>
    <p v-for="m in messages" :key="m" class="field-error">{{ m }}</p>
  </fieldset>

  <div v-else :class="['field', { 'ai-written': aiWritten }]">
    <div v-if="altAi || translateAi" class="field-head">
      <label :for="id" class="field-label">
        {{ text }}<span v-if="field.required" class="field-required" aria-hidden="true">*</span><span v-if="field.localized" class="field-locale" :title="t('locale.localized')" aria-hidden="true">{{ contentLocale()?.toUpperCase() }}</span>
      </label>
      <AiButton v-if="altAi" :label="t('ai.writeAlt')" :busy="aiBusy" @run="writeAlt" />
      <AiButton v-else :label="t('ai.translateFrom', { locale: fromLanguage })" :busy="aiBusy" @run="translateField" />
    </div>
    <label v-else :for="id" class="field-label">
      {{ text }}<span v-if="field.required" class="field-required" aria-hidden="true">*</span>
      <span v-if="field.localized" class="field-locale" :title="t('locale.localized')" aria-hidden="true">{{ contentLocale()?.toUpperCase() }}</span>
    </label>

    <input
      v-if="field.type === 'text' || field.type === 'email' || field.type === 'slug'"
      :id="id"
      class="input"
      :type="field.type === 'email' ? 'email' : 'text'"
      :value="modelValue ?? ''"
      :maxlength="field.maxLength"
      :disabled="readOnly"
      :aria-required="field.required ? 'true' : undefined"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? errorId : undefined"
      @input="set(($event.target as HTMLInputElement).value); aiWritten = false"
    />
    <textarea
      v-else-if="field.type === 'textarea'"
      :id="id"
      class="textarea"
      :value="(modelValue as string) ?? ''"
      :maxlength="field.maxLength"
      :disabled="readOnly"
      :aria-required="field.required ? 'true' : undefined"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? errorId : undefined"
      @input="set(($event.target as HTMLTextAreaElement).value); aiWritten = false"
    />
    <input
      v-else-if="field.type === 'number'"
      :id="id"
      class="input"
      type="number"
      step="any"
      :value="numberValue"
      :min="field.min"
      :max="field.max"
      :disabled="readOnly"
      :aria-required="field.required ? 'true' : undefined"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? errorId : undefined"
      @input="onNumber(($event.target as HTMLInputElement).value)"
    />
    <input
      v-else-if="field.type === 'date'"
      :id="id"
      class="input"
      type="datetime-local"
      :value="toLocalInput(modelValue)"
      :disabled="readOnly"
      :aria-required="field.required ? 'true' : undefined"
      :aria-invalid="invalid"
      :aria-describedby="[invalid ? errorId : '', zoneDiffers ? `${id}-zone` : ''].join(' ').trim() || undefined"
      @input="set(fromLocalInput(($event.target as HTMLInputElement).value))"
    />
    <ZoneNote v-if="field.type === 'date'" :id="`${id}-zone`" />
    <select
      v-else-if="field.type === 'select'"
      :id="id"
      class="select"
      :value="modelValue ?? ''"
      :disabled="readOnly"
      :aria-required="field.required ? 'true' : undefined"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? errorId : undefined"
      @change="set(($event.target as HTMLSelectElement).value || null)"
    >
      <option value="">{{ t('field.none') }}</option>
      <option v-for="option in field.options" :key="option.value" :value="option.value">
        {{ label(option.label, option.value) }}
      </option>
    </select>
    <textarea
      v-else-if="field.type === 'json'"
      :id="id"
      class="textarea mono"
      :value="jsonText"
      :disabled="readOnly"
      :aria-invalid="invalid || jsonError"
      :aria-describedby="invalid || jsonError ? errorId : undefined"
      @input="onJsonInput(($event.target as HTMLTextAreaElement).value)"
    />
    <RichTextField
      v-else-if="field.type === 'richText'"
      :id="id"
      :blocks="field.blocks"
      :path="path"
      :errors="errors"
      :model-value="modelValue as Record<string, unknown> | null"
      :read-only="readOnly"
      :invalid="invalid"
      @update:model-value="set"
    />
    <RelationshipField
      v-else-if="field.type === 'relationship'"
      :id="id"
      :to="field.to ?? ''"
      :has-many="field.hasMany === true"
      :filter-path="field.filtered ? path : undefined"
      :no-create="field.noCreate === true"
      :model-value="modelValue"
      :read-only="readOnly"
      :invalid="invalid"
      @update:model-value="set"
    />
    <UploadManyField
      v-else-if="field.type === 'upload' && field.hasMany"
      :id="id"
      :label="text"
      :model-value="modelValue"
      :read-only="readOnly || noMedia"
      :invalid="invalid"
      :mime-types="field.mimeTypes"
      :folder="field.folder"
      :filter-path="field.filtered ? path : undefined"
      :min-rows="field.minRows"
      :max-rows="field.maxRows"
      @update:model-value="set"
    />
    <UploadField
      v-else-if="field.type === 'upload'"
      :id="id"
      :model-value="modelValue"
      :read-only="readOnly || noMedia"
      :invalid="invalid"
      :mime-types="field.mimeTypes"
      :folder="field.folder"
      :filter-path="field.filtered ? path : undefined"
      @update:model-value="set"
    />

    <p v-if="noMedia" class="field-hint">
      {{ t('field.noAccess', { label: label(findCollection('media')?.labels?.plural, 'media') }) }}
    </p>
    <span v-if="field.type === 'slug' && field.from" class="field-hint">↳ {{ field.from }}</span>
    <p v-if="aiError" class="field-error" role="alert">{{ aiError }}</p>
    <p v-if="aiWritten" class="field-hint ai-hint" role="status">
      {{ t(aiHint) }}
      <button type="button" class="btn btn-ghost btn-sm" @click="undoAi">{{ t('ai.undo') }}</button>
    </p>
    <p v-if="jsonError" :id="errorId" class="field-error">{{ t('field.invalidJson') }}</p>
    <p v-for="m in messages" :id="errorId" :key="m" class="field-error">{{ m }}</p>
  </div>

  <PluginElement
    v-for="(component, i) in field.admin?.after ?? []"
    :key="`${i}-${component.tag}`"
    :component="component"
    :value="modelValue ?? null"
    :path="path"
    :field="field"
    :label="text"
    :read-only="readOnly"
  />
  <!-- Help from the config (`admin.description`). -->
  <p v-if="field.description" class="field-hint field-description">{{ label(field.description, '') }}</p>
  </div>
</template>

<style scoped>
.field-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
}
/* Written by AI: marked until the user checks and changes it, or saves. */
.ai-written :is(.input, .textarea) {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}
.ai-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.5rem;
  color: var(--accent-ink);
}
.field-slot {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}
.group {
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.group > legend {
  padding: 0 0.35rem;
}
.options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.25rem;
}
</style>
