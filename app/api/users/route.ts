import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { verifyPin } from '@/lib/parent'

export async function GET() {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .order('created_at')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const supabase = createServiceClient()
  const { name, avatar_emoji, avatar_color } = await req.json()
  const clean = String(name ?? '').trim()
  if (!clean || clean.length > 30) return NextResponse.json({ error: 'Name must be 1–30 characters' }, { status: 400 })

  const { data: user, error } = await supabase
    .from('users')
    .insert({ name: clean, avatar_emoji, avatar_color })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json(user, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const supabase = createServiceClient()
  const { id, ...body } = await req.json()
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  if ('name' in body && !String(body.name ?? '').trim()) return NextResponse.json({ error: 'Name required' }, { status: 400 })

  // Only touch the fields that were sent.
  const patch: Record<string, unknown> = {}
  for (const key of ['name', 'avatar_emoji', 'avatar_color', 'main_language', 'second_language']) {
    if (key in body) patch[key] = body[key] === '' ? null : body[key]
  }

  const { data: user, error } = await supabase
    .from('users')
    .update(patch)
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(user)
}

// Removing a reader deletes their whole reading history and points, so it needs
// the parent PIN, sent as { id, pin }.
export async function DELETE(req: NextRequest) {
  const supabase = createServiceClient()
  const { id, pin } = await req.json()
  if (!(await verifyPin(supabase, pin))) return NextResponse.json({ error: 'Wrong PIN' }, { status: 401 })
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error } = await supabase.from('users').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
