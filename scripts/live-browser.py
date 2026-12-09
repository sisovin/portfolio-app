"""Live Next/Nest acceptance. Run only with an isolated test database. Python Playwright required."""
import hashlib,os,re,secrets,sqlite3,time,json
from contextlib import closing
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
base=os.getenv('SMOKE_BASE','http://localhost:3000')
assert re.fullmatch(r'http://(?:localhost|127\.0\.0\.1)(?::\d+)?',base)
assert os.getenv('SMOKE_ALLOW_WRITE')=='yes', 'Use a disposable database only'
admin=os.environ['ADMIN_EMAIL']; password=os.environ['ADMIN_PASSWORD'];stamp=str(time.time_ns()); email=f'browser-{stamp}@example.invalid';userpass='  Browser Test Password 123  '
evidence=Path(os.getenv('ACCEPTANCE_EVIDENCE','evidence/live'));evidence.mkdir(parents=True,exist_ok=True)
checks=[];errors=[]

def fixture_token(email, purpose):
    # Supply a known token in the disposable database to exercise the browser
    # confirmation and reset pages without sending mail to an external service.
    token=secrets.token_hex(32)
    with closing(sqlite3.connect(os.environ['DATABASE_PATH'])) as db, db:
        result=db.execute(
            'UPDATE auth_tokens SET token_hash=? WHERE purpose=? AND used_at IS NULL '
            'AND user_id=(SELECT id FROM users WHERE email=?)',
            (hashlib.sha256(token.encode()).hexdigest(),purpose,email))
        assert result.rowcount==1
    return token

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
    no_script=browser.new_context(java_script_enabled=False)
    static_login=no_script.new_page()
    static_login.goto(base+'/user/login')
    expect(static_login.get_by_role('button',name='Sign in',exact=True)).to_be_disabled()
    expect(static_login.locator('form')).to_have_attribute('method','post')
    no_script.close()
    checks.append('sign-in waits for the client and uses POST')
    context=browser.new_context(viewport={'width':1440,'height':900},reduced_motion='reduce')
    page=context.new_page();page.on('pageerror',lambda exc:errors.append(str(exc)))
    def go(route):
        response=page.goto(base+route,wait_until='domcontentloaded');assert response and response.status==200,(route,response.status if response else None)
        expect(page.locator('h1')).to_be_visible();assert 'unavailable' not in page.locator('h1').inner_text().lower()
    def layout(route,width):
        page.set_viewport_size({'width':width,'height':900});go(route)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),(route,width,'overflow')
        expect(page.get_by_role('navigation',name='Main navigation')).to_be_visible() if width>=1024 else expect(page.get_by_role('button',name='Open menu')).to_be_visible()
        checks.append(f'layout {route} {width}')
    for w in (320,390,768,1024,1440):
        for route in ('/','/about','/projects','/blog','/skills','/experiences','/contact','/admin/login','/user/login','/user/register'):
            layout(route,w)
    page.set_viewport_size({'width':390,'height':900});go('/');page.get_by_role('button',name='Open menu').click();mobile=page.get_by_role('navigation',name='Mobile navigation');expect(mobile).to_be_visible();mobile.get_by_role('link',name='Projects').click();expect(page).to_have_url(base+'/projects');expect(mobile).to_have_count(0);checks.append('mobile navigation')
    page.set_viewport_size({'width':1440,'height':900});go('/projects')
    filters=page.get_by_role('group',name='Project concept categories')
    def category(name):
        return filters.get_by_role('button',name=name,exact=True)
    for name in ('All Concepts','Books Edition','Business Plan','Programming Codes','AI Contents','AI Agent Automation','Concept'):
        expect(category(name)).to_have_count(1)
    category('Books Edition').click()
    expect(page.get_by_text('No published concepts in this category yet.')).to_be_visible()
    category('Concept').click()
    expect(category('Concept')).to_have_attribute('aria-pressed','true')
    expect(page.get_by_role('heading',name='AI Workflow Studio')).to_be_visible()
    category('All Concepts').click()
    checks.append('built-in, empty and legacy project filters')
    for route in ('/projects/ai-workflow-studio','/blog/human-centered-ai'):go(route)
    go('/admin/dashboard');expect(page.get_by_role('heading',name='Sign in to continue.')).to_be_visible();checks.append('anonymous dashboard denied')
    go('/admin/login');page.get_by_label('Email address').fill(admin);page.get_by_label('Password',exact=True).fill(password);page.get_by_role('button',name='Access dashboard').click();expect(page).to_have_url(base+'/admin/dashboard');expect(page.get_by_role('heading',name='Dashboard.',exact=True)).to_be_visible(timeout=15000)
    assert any(c['name']=='portfolio_session' and c['httpOnly'] and c['sameSite']=='Lax' for c in context.cookies());checks.append('admin browser login and cookie')
    page.get_by_role('button',name='Projects',exact=True).click();page.get_by_role('button',name='Add entry').click();title='Browser acceptance '+stamp;slug='browser-'+stamp;page.get_by_label('Title',exact=True).fill(title);page.get_by_label('URL slug (optional)').fill(slug);page.get_by_label('Summary').fill('Temporary browser acceptance record')
    category_name='Field Research'
    category_entry=page.get_by_label('Project category',exact=False)
    expect(category_entry).to_have_attribute('list','project-category-options')
    assert page.locator('#project-category-options option[value="Books Edition"]').count()==1
    category_entry.fill('  '+category_name+'  ')
    editor=page.get_by_label('Full content (formatted Markdown)');editor.fill('## Test content\nFormatted');editor.evaluate('(el) => {el.focus(); el.setSelectionRange(el.value.length-9, el.value.length)}');page.get_by_role('button',name='Bold',exact=True).click();expect(editor).to_have_value('## Test content\n**Formatted**');page.get_by_role('button',name='Preview',exact=True).click();expect(page.get_by_role('heading',name='Test content')).to_be_visible();expect(page.locator('.rich-text strong')).to_have_text('Formatted');page.get_by_role('button',name='Save draft').click();expect(page.get_by_role('status')).to_contain_text('Draft saved.');row=page.get_by_role('row').filter(has_text=title);expect(row).to_contain_text('Draft');assert page.request.get(base+'/api/public/items/projects/'+slug).status==404
    archive=context.new_page()
    archive.goto(base+'/projects')
    expect(archive.get_by_role('button',name=category_name,exact=True)).to_have_count(0)
    row.get_by_role('button',name='Edit',exact=True).click();editor=page.get_by_label('Full content (formatted Markdown)');editor.fill('## Test content\n**Formatted**\nEdited revision');page.get_by_role('button',name='Save draft').click();expect(page.get_by_role('status')).to_contain_text('Draft saved.');row=page.get_by_role('row').filter(has_text=title);expect(row).to_contain_text('Draft');row.get_by_role('button',name='Submit for review').click();expect(row).to_contain_text('In review');row.get_by_role('button',name='Review revision').click();expect(page.get_by_role('heading',name='Test content')).to_be_visible();expect(page.get_by_text('Edited revision')).to_be_visible();page.get_by_role('button',name='Back to list').click();page.once('dialog',lambda dialog:dialog.accept());row.get_by_role('button',name='Approve & publish').click();expect(row).to_contain_text('Published');assert page.request.get(base+'/api/public/items/projects/'+slug).ok;checks.append('admin rich-text create, edit, save, review and publish via UI')
    item=page.request.get(base+'/api/public/items/projects/'+slug).json()
    assert item['label']==category_name
    variant={**item,'slug':slug+'-variant','title':'Category case variant','label':category_name.lower(),'published':False}
    headers={'Origin':base}
    response=page.request.post(base+'/api/admin/items',headers=headers,data=variant)
    assert response.status==201,response.status
    variant_id=response.json()['id']
    for action in ('submit','publish'):
        current=next(item for item in page.request.get(base+'/api/admin/items').json() if item['id']==variant_id)
        assert page.request.post(base+'/api/admin/items/'+str(variant_id)+'/transition',headers=headers,data={'action':action,'revision':current['revision']}).ok
    archive.reload()
    custom=archive.get_by_role('button',name=re.compile('^'+category_name+'$',re.I))
    expect(custom).to_have_count(1)
    custom.click()
    expect(archive.get_by_role('heading',name=title)).to_be_visible()
    expect(archive.get_by_role('heading',name=variant['title'])).to_be_visible()
    expect(archive.get_by_role('heading',name='AI Workflow Studio')).to_have_count(0)
    archive.close()
    checks.append('custom category publication and case deduplication')
    page.get_by_role('button',name='Media library',exact=True).click();page.get_by_label('Image file').set_input_files({'name':'browser-test.png','mimeType':'image/png','buffer':__import__('base64').b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO85yPEwMDAxMDAwMDAAAAPxgFA5x/oaAAAAABJRU5ErkJggg==')});page.get_by_label('Alternative text',exact=True).fill('Browser image');page.get_by_role('button',name='Upload image').click();expect(page.get_by_role('status')).to_contain_text('Image uploaded.');expect(page.get_by_text('browser-test.png',exact=True)).to_be_visible();media_url=page.get_by_role('link',name='Open image').first.get_attribute('href');assert media_url;anon=browser.new_context();assert anon.request.get(base+media_url).status==404;anon.close()
    media_row=page.locator('article').filter(has_text='browser-test.png').first;media_row.get_by_label('Alt text').fill('Updated browser media description');media_row.get_by_role('button',name='Save alt text').click();expect(page.get_by_role('status')).to_contain_text('Alternative text saved.')
    media_id=media_url.rsplit('/',1)[-1];headers={'Origin':base};entry=next(x for x in page.request.get(base+'/api/admin/items').json() if x['slug']==slug)
    attach={**entry,'image':media_url,'body':entry['body']+'\n![Browser media]('+media_url+')','revision':entry['revision']}
    response=page.request.put(base+'/api/admin/items/'+str(entry['id']),headers=headers,data=attach);assert response.status==200,response.status
    current=next(x for x in page.request.get(base+'/api/admin/items').json() if x['id']==entry['id'])
    for action in ('submit','publish'):
        response=page.request.post(base+'/api/admin/items/'+str(entry['id'])+'/transition',headers=headers,data={'action':action,'revision':current['revision']});assert response.status==201,response.status
        current=next(x for x in page.request.get(base+'/api/admin/items').json() if x['id']==entry['id'])
    assert page.request.get(base+media_url).status==200
    anon=browser.new_context();assert anon.request.get(base+media_url).status==200;anon.close()
    assert page.request.delete(base+'/api/admin/media/'+media_id,headers=headers).status==409
    checks.append('media upload, alt-text edit, administrator preview and anonymous denial')
    page.get_by_role('button',name='Homepage',exact=True).click();page.get_by_label('Call to action title').fill('Browser CTA');page.locator('label').filter(has_text=title).locator('input[type=checkbox]').check();page.get_by_role('button',name='Save homepage').click();expect(page.get_by_role('status')).to_contain_text('Homepage updated.');public_home=page.request.get(base+'/api/public/portfolio').json()['home'];assert public_home['ctaTitle']=='Browser CTA';assert entry['id'] in public_home['featuredIds'];checks.append('homepage configuration, featured project and public persistence')
    page.get_by_role('button',name='Publishing history',exact=True).click();expect(page.get_by_role('cell',name='publish',exact=True).first).to_be_visible();checks.append('publishing history UI')
    page.get_by_role('button',name='Overview',exact=True).click()
    for w in (390,1440):
        page.set_viewport_size({'width':w,'height':900});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1');page.screenshot(path=str(evidence/f'admin-{w}.png'))
    page.get_by_role('button',name='Sign out').click();expect(page).to_have_url(base+'/');assert not page.request.get(base+'/api/auth/me').json()['user'];checks.append('admin logout')
    go('/user/register');page.get_by_label('Full name').fill('Browser Member');page.get_by_label('Email address').fill(email);page.get_by_label('Password',exact=True).fill(userpass);page.get_by_role('button',name='Create account',exact=True).click();expect(page.get_by_role('status')).to_contain_text('pending email verification')
    assert page.request.get(base+'/api/auth/me').json()['user'] is None
    token=fixture_token(email,'verify_email')
    go('/auth/verify-email?token='+token);expect(page.get_by_role('status')).to_contain_text('Your email is verified.')
    page.reload();expect(page.get_by_role('alert').filter(has_text='Verification link is invalid or expired.')).to_be_visible()
    def sign_in(password, expected=201):
        go('/user/login')
        page.get_by_label('Email address').fill(email)
        page.get_by_label('Password',exact=True).fill(password)
        with page.expect_response(lambda response: response.url==base+'/api/auth/login/user' and response.request.method=='POST') as login:
            page.get_by_role('button',name='Sign in',exact=True).click()
        assert login.value.status==expected, f'User sign-in expected HTTP {expected}, got {login.value.status}'
    sign_in(userpass);expect(page).to_have_url(base+'/user/dashboard');expect(page.get_by_role('heading',name='Welcome, Browser Member.')).to_be_visible();assert page.request.get(base+'/api/admin/items').status==403
    go('/user/dashboard?tab=security');expect(page.get_by_role('heading',name='Account security',exact=True)).to_be_visible()
    checks.append('verified sign-in and security dashboard deep link')
    go('/projects/ai-workflow-studio');page.get_by_role('button',name='Save to dashboard').click();expect(page.get_by_role('button',name='Saved',exact=True)).to_be_visible();go('/user/dashboard');page.get_by_role('button',name='Saved content',exact=True).click();expect(page.get_by_role('link',name='AI Workflow Studio')).to_be_visible();page.get_by_role('button',name='Remove').click();expect(page.get_by_text('Nothing saved yet.',exact=False)).to_be_visible();checks.append('registration role isolation and bookmark lifecycle')
    go('/auth/forgot-password');page.get_by_label('Email address').fill(email);page.get_by_role('button',name='Send recovery link').click();expect(page.get_by_role('status')).to_contain_text('If an active account matches')
    token=fixture_token(email,'password_reset')
    updated_password='  Browser Updated Password 456  '
    go('/auth/reset-password?token='+token)
    page.get_by_label('New password',exact=True).fill(updated_password);page.get_by_label('Confirm password',exact=True).fill(updated_password)
    page.get_by_role('button',name='Save new password').click();expect(page.get_by_role('status')).to_contain_text('All previous sessions have been revoked')
    assert page.request.get(base+'/api/auth/me').json()['user'] is None
    sign_in(userpass,401);expect(page.locator('form').get_by_role('alert')).to_be_visible()
    sign_in(updated_password);expect(page).to_have_url(base+'/user/dashboard')
    checks.append('password recovery revokes session and preserves exact password')
    go('/contact');page.get_by_label('Your name').fill('Browser Visitor');page.get_by_label('Email').fill('browser@example.invalid');page.get_by_label('Subject').fill('Browser '+stamp);page.get_by_label('Message',exact=True).fill('Test message for disposable acceptance database.');page.get_by_role('button',name='Send message').click();expect(page.get_by_role('status')).to_contain_text('Your message has been received.');checks.append('contact form')
    assert not errors,errors
    browser.close()
(evidence/'live-browser.json').write_text(json.dumps({'checks':checks,'passed':len(checks),'pageErrors':errors},indent=2));print(f'PASS: {len(checks)} live browser checks')
