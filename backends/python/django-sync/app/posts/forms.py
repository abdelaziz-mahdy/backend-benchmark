from django import forms


class FeedForm(forms.Form):
    limit = forms.IntegerField(min_value=1, max_value=50, required=False)


class PostForm(forms.Form):
    # strip=False: store the title and body exactly as sent.
    title = forms.CharField(min_length=1, max_length=200, strip=False)
    body = forms.CharField(min_length=1, max_length=5000, strip=False)
