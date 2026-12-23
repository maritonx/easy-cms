import { ref } from 'vue'
import { ApiError } from './api'

/** The dialog that asks (`ConfirmOwner.vue`): set while it is open, called with the answer. */
export const asking = ref<((confirmed: boolean) => void) | null>(null)

/**
 * Runs a request that changes how the account is signed in to. When the server wants to know it is
 * still them (`CONFIRM_REQUIRED`), asks and runs it again. Returns `undefined` when they cancel.
 */
export async function asOwner<T>(request: () => Promise<T>): Promise<T | undefined> {
  try {
    return await request()
  } catch (e) {
    if (!(e instanceof ApiError) || e.errors[0]?.code !== 'CONFIRM_REQUIRED') throw e
    const confirmed = await new Promise<boolean>((resolve) => {
      asking.value = resolve
    })
    asking.value = null
    return confirmed ? request() : undefined
  }
}
