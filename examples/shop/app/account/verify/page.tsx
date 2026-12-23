'use client'

import { ShopError, useCustomer } from '@easy-cms/plugin-ecommerce/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { type FormEvent, Suspense, useState } from 'react'

/**
 * The page behind the link in the sign-up email. A button rather than on opening: a mail scanner
 * that opens the email's links would use up the one-time link, and get the session.
 */
function Verify() {
  const token = useSearchParams().get('token') ?? ''
  const { verifyEmail } = useCustomer()
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await verifyEmail(token)
      router.replace('/account')
    } catch (e) {
      const used = e instanceof ShopError && e.errors.length > 0
      setError(used ? 'ลิงก์หมดอายุหรือใช้ไม่ได้' : 'ไม่สำเร็จ ลองใหม่อีกครั้ง')
      setBusy(false)
    }
  }

  return (
    <form className="checkout" onSubmit={submit}>
      <h1>ยืนยันอีเมล</h1>
      <p>กดปุ่มเพื่อยืนยันอีเมลและเข้าสู่ระบบ</p>
      {error ? <p className="warn">{error}</p> : null}
      <button type="submit" disabled={busy}>
        ยืนยันอีเมล
      </button>
    </form>
  )
}

export default function VerifyPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  )
}
