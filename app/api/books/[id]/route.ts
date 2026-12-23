import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { purgeBook } from '@/lib/points'
import { verifyPin } from '@/lib/parent'

// Deleting a book needs the parent PIN, sent as { pin } in the body.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const supabase = createServiceClient()
  const { id } = await params
  const { pin } = await req.json().catch(() => ({ pin: null }))
  if (!(await verifyPin(supabase, pin))) return NextResponse.json({ error: 'Wrong PIN' }, { status: 401 })
  const { error } = await supabase
    .from('books')
    .update({ is_active: false, isbn: null }) // frees the ISBN so the book can be added again
    .eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // The book is gone, so everything that came from it goes too: its points,
  // challenge tags and reading entries (and any streak day that rested only on it).
  try {
    await purgeBook(supabase, id)
  } catch (e) {
    console.error('purgeBook failed:', e)
    return NextResponse.json({ error: `Book removed, but cleaning up its points failed: ${(e as Error).message}` }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
