"""Live Next/Nest acceptance. Run only with an isolated test database. Python Playwright required."""
import os,re,time,json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
base=os.getenv('SMOKE_BASE','http://localhost:3000')
assert re.fullmatch(r'http://(?:localhost|127\.0\.0\.1)(?::\d+)?',base)
assert os.getenv('SMOKE_ALLOW_WRITE')=='yes', 'Use a disposable database only'
admin=os.environ['ADMIN_EMAIL']; password=os.environ['ADMIN_PASSWORD'];stamp=str(time.time_ns()); email=f'browser-{stamp}@example.invalid';userpass='  Browser Test Password 123  '
evidence=Path(os.getenv('ACCEPTANCE_EVIDENCE','evidence/live'));evidence.mkdir(parents=True,exist_ok=True)
checks=[];errors=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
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
    page.set_viewport_size({'width':1440,'height':900});go('/projects');page.get_by_role('button',name='Concept',exact=True).click();expect(page.get_by_role('button',name='Concept',exact=True)).to_have_attribute('aria-pressed','true');page.get_by_role('button',name='All',exact=True).click();checks.append('project filter')
    for route in ('/projects/ai-workflow-studio','/blog/human-centered-ai'):go(route)
    go('/admin/dashboard');expect(page.get_by_role('heading',name='Sign in to continue.')).to_be_visible();checks.append('anonymous dashboard denied')
    go('/admin/login');page.get_by_label('Email address').fill(admin);page.get_by_label('Password',exact=True).fill(password);page.get_by_role('button',name='Access dashboard').click();expect(page).to_have_url(base+'/admin/dashboard');expect(page.get_by_role('heading',name='Dashboard.',exact=True)).to_be_visible(timeout=15000)
    assert any(c['name']=='portfolio_session' and c['httpOnly'] and c['sameSite']=='Lax' for c in context.cookies());checks.append('admin browser login and cookie')
    page.get_by_role('button',name='Projects',exact=True).click();page.get_by_role('button',name='Add entry').click();title='Browser acceptance '+stamp;slug='browser-'+stamp;page.get_by_label('Title',exact=True).fill(title);page.get_by_label('URL slug (optional)').fill(slug);page.get_by_label('Summary').fill('Temporary browser acceptance record');editor=page.get_by_label('Full content (formatted Markdown)');editor.fill('## Test content\nFormatted');editor.evaluate('(el) => {el.focus(); el.setSelectionRange(el.value.length-9, el.value.length)}');page.get_by_role('button',name='Bold',exact=True).click();expect(editor).to_have_value('## Test content\n**Formatted**');page.get_by_role('button',name='Preview',exact=True).click();expect(page.get_by_role('heading',name='Test content')).to_be_visible();expect(page.locator('.rich-text strong')).to_have_text('Formatted');page.get_by_role('button',name='Save draft').click();expect(page.get_by_role('status')).to_contain_text('Draft saved.');row=page.get_by_role('row').filter(has_text=title);expect(row).to_contain_text('Draft');assert page.request.get(base+'/api/public/items/projects/'+slug).status==404
    row.get_by_role('button',name='Submit for review').click();expect(row).to_contain_text('In review');row.get_by_role('button',name='Review revision').click();expect(page.get_by_role('heading',name='Test content')).to_be_visible();page.get_by_role('button',name='Back to list').click();page.once('dialog',lambda dialog:dialog.accept());row.get_by_role('button',name='Approve & publish').click();expect(row).to_contain_text('Published');assert page.request.get(base+'/api/public/items/projects/'+slug).ok;checks.append('admin draft and publish via UI')
    page.get_by_role('button',name='Media library',exact=True).click();page.get_by_label('Image file').set_input_files({'name':'browser-test.png','mimeType':'image/png','buffer':__import__('base64').b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO85yPEwMDAxMDAwMDAAAAPxgFA5x/oaAAAAABJRU5ErkJggg==')});page.get_by_label('Alternative text',exact=True).fill('Browser image');page.get_by_role('button',name='Upload image').click();expect(page.get_by_role('status')).to_contain_text('Image uploaded.');expect(page.get_by_text('browser-test.png',exact=True)).to_be_visible();media_url=page.get_by_role('link',name='Open image').first.get_attribute('href');assert page.request.get(base+media_url).ok;anon=browser.new_context();assert anon.request.get(base+media_url).status==404;anon.close();checks.append('media upload UI and anonymous denial')
    page.get_by_role('button',name='Homepage',exact=True).click();page.get_by_label('Call to action title').fill('Browser CTA');page.get_by_role('button',name='Save homepage').click();expect(page.get_by_role('status')).to_contain_text('Homepage updated.');assert page.request.get(base+'/api/public/portfolio').json()['home']['ctaTitle']=='Browser CTA';checks.append('homepage configuration UI')
    page.get_by_role('button',name='Publishing history',exact=True).click();expect(page.get_by_role('cell',name='publish',exact=True).first).to_be_visible();checks.append('publishing history UI')
    page.get_by_role('button',name='Overview',exact=True).click()
    for w in (390,1440):
        page.set_viewport_size({'width':w,'height':900});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1');page.screenshot(path=str(evidence/f'admin-{w}.png'))
    page.get_by_role('button',name='Sign out').click();expect(page).to_have_url(base+'/');assert not page.request.get(base+'/api/auth/me').json()['user'];checks.append('admin logout')
    go('/user/register');page.get_by_label('Full name').fill('Browser Member');page.get_by_label('Email address').fill(email);page.get_by_label('Password',exact=True).fill(userpass);page.get_by_role('button',name='Create account',exact=True).click();expect(page).to_have_url(base+'/user/dashboard');expect(page.get_by_role('heading',name='Welcome, Browser Member.')).to_be_visible();assert page.request.get(base+'/api/admin/items').status==403
    go('/projects/ai-workflow-studio');page.get_by_role('button',name='Save to dashboard').click();expect(page.get_by_role('button',name='Saved',exact=True)).to_be_visible();go('/user/dashboard');page.get_by_role('button',name='Saved content',exact=True).click();expect(page.get_by_role('link',name='AI Workflow Studio')).to_be_visible();page.get_by_role('button',name='Remove').click();expect(page.get_by_text('Nothing saved yet.',exact=False)).to_be_visible();checks.append('registration role isolation and bookmark lifecycle')
    page.get_by_role('button',name='Sign out').click();expect(page).to_have_url(base+'/');go('/user/login');page.get_by_label('Email address').fill(email);page.get_by_label('Password',exact=True).fill(userpass);page.get_by_role('button',name='Sign in',exact=True).click();expect(page).to_have_url(base+'/user/dashboard');checks.append('exact password login including spaces')
    go('/contact');page.get_by_label('Your name').fill('Browser Visitor');page.get_by_label('Email').fill('browser@example.invalid');page.get_by_label('Subject').fill('Browser '+stamp);page.get_by_label('Message',exact=True).fill('Test message for disposable acceptance database.');page.get_by_role('button',name='Send message').click();expect(page.get_by_role('status')).to_contain_text('Your message has been received.');checks.append('contact form')
    assert not errors,errors
    browser.close()
(evidence/'live-browser.json').write_text(json.dumps({'checks':checks,'passed':len(checks),'pageErrors':errors},indent=2));print(f'PASS: {len(checks)} live browser checks')
